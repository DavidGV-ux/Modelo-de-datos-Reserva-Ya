// index.js - Servidor Express: webhook Meta (verificación HMAC), eventos internos y salud
const express = require('express');
const config = require('./config');
const Utils = require('./utils');
const whatsappService = require('./Services/whatsappService');
const orchestrator = require('./Services/orchestrator');
const dbService = require('./Services/dbService');
const reservayaApi = require('./Services/reservaYaApi');
const roleService = require('./Services/roleService');
const { notifyNewAppointment } = require('./Services/notifyService');

const app = express();

app.use(
  express.json({
    verify: (req, res, buf) => {
      req.rawBody = buf; // para verificar la firma X-Hub-Signature-256
    },
  }),
);

app.get('/health', (req, res) => {
  res.json({ ok: true, ts: new Date().toISOString(), env: config.nodeEnv });
});

// Verificación inicial que pide Meta al registrar el webhook
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token === config.whatsapp.verifyToken) {
    Utils.log('info', 'Webhook verificado por Meta.');
    return res.send(challenge);
  }
  return res.status(403).send('Verificación de webhook fallida.');
});

// Mensajes entrantes de WhatsApp
app.post('/webhook', async (req, res) => {
  if (!Utils.verifyWhatsAppSignature(req.rawBody, req.headers['x-hub-signature-256'], [config.whatsapp.appSecret, config.whatsapp.appSecretAlt])) {
    Utils.log('warn', 'Firma de webhook inválida. Rechazado.');
    return res.status(403).send('Firma inválida.');
  }

  const validation = Utils.validateWhatsAppMessage(req.body);
  if (!validation.valid) return res.status(200).send('REJECTED');

  const info = Utils.extractMessageInfo(req.body);
  if (!info) return res.status(200).send('REJECTED');

  // Multi-número: solo atendemos los eventos de NUEStro número (phone id del
  // 312). Los eventos de otros números (315 de fyn, etc.) se reenVIAN intactos
  // (bytes crudos + firma original) a fyn para que su bot siga funcionando.
  const isOurs = info.phoneNumberId && String(info.phoneNumberId) === String(config.whatsapp.phoneId);
  if (!isOurs) {
    if (config.fyn.webhookUrl) {
      const fwd = await Utils.forwardWebhook(req.rawBody, req.headers['x-hub-signature-256'], config.fyn.webhookUrl);
      if (fwd) Utils.log('info', `Reenviado a fyn (${info.phoneNumberId || 'sin pid'}).`);
      else Utils.log('warn', `Fallo reenvío a fyn (${info.phoneNumberId || info.from || '?'}).`);
    } else {
      Utils.log('info', `Evento no nuestro (${info.phoneNumberId || 'sin pid'}), sin fyn configurado, ignorado.`);
    }
    return res.status(200).send('OK');
  }

  if (info.isEmpty || info.hasStatus) {
    const status = req.body?.entry?.[0]?.changes?.[0]?.value?.statuses?.[0];
    if (status) {
      const errorDetail = Array.isArray(status.errors) && status.errors.length
        ? ` (${status.errors.map((e) => `${e.code}:${e.title || e.message || 'error'}`).join('; ')})`
        : '';
      Utils.log('info', `WhatsApp status ${status.status} para ${status.recipient_id}${errorDetail}`);
    }
    return res.status(200).send('OK'); // solo statuses (recibos), no responder
  }

  whatsappService.markRead(info.from).catch(() => {});

  // Verificación por mensaje entrante: el usuario envía desde su WhatsApp el
  // mensaje predefinido del deep link (token RY-...) o un código legacy de
  // 6 dígitos. El Back valida que el remitente sea el teléfono del registro.
  const { matchVerificationCode, verificationFailureMessage } = require('./audit-helpers');
  const sendVerificationFailure = async (phone, error) => {
    try {
      await whatsappService.sendMessage(phone, verificationFailureMessage(error));
      Utils.log('info', `Motivo de verificación fallida enviado a ${phone}`);
    } catch (sendErr) {
      Utils.log('warn', `No se pudo avisar del fallo a ${phone}: ${sendErr.message}`);
    }
  };
  const codeMatch = info.isEmpty || info.hasStatus ? null : matchVerificationCode(info.messageBody);
  if (codeMatch) {
    const value = codeMatch[0];
    const verificationPayload = /^RY-/i.test(value)
      ? { phone: info.from, verificationToken: value }
      : { phone: info.from, code: value };
    try {
      const verifyResp = await reservayaApi.client.post(
        '/public/whatsapp/verify-code',
        verificationPayload,
        {
          headers: {
            'content-type': 'application/json',
            ...(config.reservaYa.botSecret ? { 'x-whatsapp-secret': config.reservaYa.botSecret } : {}),
          },
          timeout: config.reservaYa.requestTimeoutMs,
        },
      );
      if (verifyResp.data?.ok) {
        // El lookup pudo cachear el número como no verificado antes del código.
        roleService.invalidate(Utils.phoneDigits(info.from));
        // Enviar mensaje de confirmación al usuario por WhatsApp
        try {
          const phone = info.from;
          const welcomeMessage =
            `✅ *Cuenta verificada*\n\n` +
            `Tu número de WhatsApp ha sido verificado correctamente.\n\n` +
            `Ya puedes iniciar sesión en ReservaYa con tu correo electrónico y contraseña.\n\n` +
            `¡Gracias por registrarte! 🎉`;
          await whatsappService.sendMessage(phone, welcomeMessage);
          Utils.log('info', `Mensaje de bienvenida enviado a ${phone} tras verificación`);
        } catch (welcomeErr) {
          Utils.log('warn', `No se pudo enviar bienvenida a ${info.from}: ${welcomeErr.message}`);
        }
      } else {
        await sendVerificationFailure(info.from, verifyResp.data?.error);
      }
      Utils.log('info', `user.code-received desde whatsapp: ${info.from} (ok=${verifyResp.data?.ok})`);
      return res.status(200).send('ok');
    } catch (err) {
      Utils.log('error', `user.code-received verify failed: ${err.message}`);
      await sendVerificationFailure(info.from, err);
      // 200 para que Meta no reintente y el usuario no reciba el mismo aviso varias veces.
      return res.status(200).send('ok');
    }
  }

  // IMPORTANTE: esperamos el procesamiento antes de responder. Si se responde
  // al HTTP API sin esperar, el runtime congela el loop de eventos y el bot
  // no llega a atender el mensaje.
  try {
    await orchestrator.handleIncoming({
      from: info.from,
      messageBody: info.messageBody,
      userName: info.userName,
      messageId: info.messageId,
      messageType: info.messageType,
    });
  } catch (err) {
    Utils.log('error', `handleIncoming: ${err.message}`);
  }

  return res.status(200).send('OK');
});

// Eventos internos publicados por el Back (appointment.created)
app.post('/internal/events', async (req, res) => {
  const token = config.reservaYa.eventsAllowed;
  const auth = req.headers.authorization || '';
  if (!token || auth !== `Bearer ${token}`) {
    Utils.log('warn', 'Intento sin autorización a /internal/events.');
    return res.status(403).send('forbidden');
  }

  const event = req.body?.type || req.body?.event;
  if (event === 'appointment.created') {
    const { appointment, tenant, professional } = req.body || {};
    if (!appointment?.id || !appointment?.tenantId) {
      return res.status(400).send('invalid event');
    }
    try {
      await dbService.connect();
      await dbService.saveAppointmentEvent(appointment, tenant, professional);
      await notifyNewAppointment({
        ownerPhone: tenant?.businessPhone || null,
        professionalPhone: professional?.phone || null,
        clientPhone: appointment.clientPhone || null,
        tenantName: tenant?.name || 'ReservaYa',
        serviceName: appointment.serviceName,
        clientName: appointment.clientName,
        price: appointment.price,
        currency: appointment.currency,
        startTime: appointment.startTime,
        timezone: tenant?.timezone || 'America/Bogota',
        paymentReference: appointment.paymentReference,
        status: appointment.status,
      });
      return res.status(200).send('ok');
    } catch (err) {
      // Si falla la BD, igual acusamos recibo (más adelante el cron lo reconstruye vía lookup)
      Utils.log('error', `appointment.created: ${err.message}`);
      return res.status(200).send('accepted');
    }
  }

  if (event === 'appointment.updated') {
    try {
      await dbService.connect();
      const { appointment, tenant, professional } = req.body || {};
      if (appointment?.id && appointment?.tenantId) {
        await dbService.saveAppointmentEvent(appointment, tenant, professional);
      }
    } catch (err) {
      Utils.log('error', `appointment.updated: ${err.message}`);
    }
    return res.status(200).send('ok');
  }

  // El usuario completo su perfil web (teléfono + ciudad): le enviamos la
  // invitación a usar el servicio por WhatsApp con asistente de IA.
  // Envía el código de 6 dígitos para verificar el número del usuario recién
  // registrado. Mensaje predefinido (sin IA): se envía tal cual.
  if (event === 'user.verify-code') {
    const user = req.body?.user || {};
    const phone = Utils.normalizePhoneE164(user.phone);
    if (!phone) {
      return res.status(400).send('invalid user phone');
    }
    const code = String(user.code ?? '').trim();
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).send('invalid code');
    }
    try {
      const name = user.name ? `Hola *${user.name}* 👋` : 'Hola 👋';
      const channel = String(user.channel || 'reservaya');
      let sentWithTemplate = false;
      let sentWithText = false;
      let sentViaFyn = false;

      // Canal alternativo: enviar el código vía el bot de FYN (no depende de
      // la aprobación de plantillas de Meta para el primer contacto).
      if (channel === 'fyn') {
        try {
          sentViaFyn = await whatsappService.sendVerificationCodeViaFyn({ phone, code, name });
        } catch (fynErr) {
          Utils.log('warn', `user.verify-code via FYN fallo: ${fynErr.message}`);
        }
      }

      if (!sentViaFyn) {
        if (config.whatsapp.codeTemplate) {
          try {
            await whatsappService.sendTemplate(
              phone,
              config.whatsapp.codeTemplate,
              config.whatsapp.codeTemplateLang,
              [code],
              { otpButton: true },
            );
            sentWithTemplate = true;
          } catch (templateErr) {
            Utils.log('warn', `user.verify-code plantilla fallo: ${templateErr.message}; usando texto libre`);
          }
        }
        if (!sentWithTemplate) {
          const message =
            `${name}\n` +
            `Tu código de verificación de *ReservaYa* es: *${code}*\n\n` +
            `Ingrésalo en ReservaYa para continuar. ` +
            `El código vence en 10 minutos. Si no lo solicitaste, ignora este mensaje.`;
          await whatsappService.sendMessage(phone, message);
          sentWithText = true;
        }
      }

      const delivered = sentViaFyn || sentWithTemplate || sentWithText;
      if (delivered) {
        Utils.log('info', `user.verify-code enviado a ${phone} (canal ${channel})${sentViaFyn ? ' (fyn)' : sentWithTemplate ? ' (plantilla)' : ' (texto)'}`);
        return res.status(200).send('ok');
      }
      Utils.log('error', `user.verify-code no se pudo enviar a ${phone} (canal ${channel})`);
      return res.status(502).send('verify-code failed');
    } catch (err) {
      Utils.log('error', `user.verify-code: ${err.message}`);
      return res.status(502).send('verify-code failed');
    }
  }

  if (event === 'user.invite') {
    const user = req.body?.user || {};
    const phone = Utils.normalizePhoneE164(user.phone);
    if (!phone) {
      return res.status(400).send('invalid user phone');
    }
    try {
      const greeting = user.name ? `Hola *${user.name}* 👋` : 'Hola 👋';
      const city = user.city ? ` en *${user.city}*` : '';
      const message =
        `${greeting}\nSoy el asistente de *ReservaYa*.\n\n` +
        `Con tu cuenta ya puedes agendarte también por este chat: escribeme tu necesidad ` +
        `(ej. *"corte de cabello accesible"*, *"café por menos de 10.000 pesos"*${city ? `, *"en ${user.city}"*` : ''}) ` +
        `y con mi asistente de IA te ayudo a encontrar negocios, comparar precios, reservar y ` +
        `recibir recordatorios. ¡Sin salir de WhatsApp! 📲`;

      // El primer contacto debe usar plantilla: si el usuario nunca ha escrito
      // al bot, Meta puede aceptar el texto pero no entregarlo (ventana 24 h).
      let sentWithTemplate = false;
      if (config.whatsapp.welcomeTemplate) {
        try {
          await whatsappService.sendTemplate(
            phone,
            config.whatsapp.welcomeTemplate,
            config.whatsapp.welcomeTemplateLang,
            [user.name || 'amigo'],
          );
          sentWithTemplate = true;
        } catch (templateErr) {
          Utils.log('warn', `user.invite plantilla fallo: ${templateErr.message}; usando texto libre`);
        }
      }
      if (!sentWithTemplate) {
        await whatsappService.sendMessage(phone, message);
      }
      Utils.log('info', `user.invite enviado a ${phone}${sentWithTemplate ? ' (plantilla)' : ' (texto)'}`);
      return res.status(200).send('ok');
    } catch (err) {
      Utils.log('error', `user.invite: ${err.message}`);
      // 502 para que el Back no marque inviteSentAt y reintente en el próximo
      // guardado del perfil si Meta rechazó el mensaje (p. ej. falta plantilla).
      return res.status(502).send('invite failed');
    }
  }

  return res.status(200).send('unknown');
});

module.exports = app;

if (require.main === module && config.nodeEnv !== 'production') {
  app.listen(config.port, () => {
    Utils.log('info', `ReservaYa-Whatsapp escuchando en el puerto ${config.port}`);
  });
}