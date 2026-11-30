// test/cancel-flow.test.js - Cancelación por WhatsApp con la misma regla de la plataforma.
const test = require('node:test');
const assert = require('node:assert/strict');

const dbService = require('../Services/dbService');
const whatsappService = require('../Services/whatsappService');
const reservaYaApi = require('../Services/reservaYaApi');
const roleService = require('../Services/roleService');
const orchestrator = require('../Services/orchestrator');

const WA = '573001112233';
const PHONE = WA;
const TENANT = {
  slug: 'barber',
  tenantId: 't1',
  name: 'Barber Estilo',
  timezone: 'America/Bogota',
};
const APPOINTMENT = {
  id: 'appt-1',
  tenantId: 't1',
  serviceSnapshot: { name: 'Corte' },
  startTime: new Date(Date.now() + 48 * 3600_000).toISOString(),
  status: 'confirmed',
  paymentStatus: 'approved',
};

let store;
let sent;
let cancelled;
let originals;

test.beforeEach(() => {
  originals = {
    connect: dbService.connect,
    markMessageProcessed: dbService.markMessageProcessed,
    getConversation: dbService.getConversation,
    upsertConversation: dbService.upsertConversation,
    clearContext: dbService.clearContext,
    sendMessage: whatsappService.sendMessage,
    resolve: roleService.resolve,
    getDirectory: reservaYaApi.getDirectory,
    getTenantBySlug: reservaYaApi.getTenantBySlug,
    getClientHistory: reservaYaApi.getClientHistory,
    cancelAppointmentByBot: reservaYaApi.cancelAppointmentByBot,
  };
  store = new Map([
    [
      PHONE,
      {
        phone: PHONE,
        waId: WA,
        name: 'Ana',
        city: 'Bogotá',
        role: 'client',
        welcomed: true,
        context: null,
      },
    ],
  ]);
  sent = [];
  cancelled = [];

  dbService.connect = async () => {};
  dbService.markMessageProcessed = async () => false;
  dbService.getConversation = async (phone) => {
    const conv = store.get(phone);
    return conv ? structuredClone(conv) : null;
  };
  dbService.upsertConversation = async (phone, patch) => {
    const current = store.get(phone) || { phone };
    store.set(phone, { ...current, ...patch });
  };
  dbService.clearContext = async (phone) => {
    const current = store.get(phone);
    if (current) {
      delete current.context;
      store.set(phone, current);
    }
  };
  whatsappService.sendMessage = async (_to, body) => {
    sent.push(body);
    return { ok: true };
  };
  roleService.resolve = async () => ({ role: 'client', phone: `+${WA}`, verified: true });
  reservaYaApi.getDirectory = async () => [TENANT];
  reservaYaApi.getTenantBySlug = async () => TENANT;
  reservaYaApi.getClientHistory = async () => [APPOINTMENT];
  reservaYaApi.cancelAppointmentByBot = async (tenantId, appointmentId, phone, reason) => {
    cancelled.push({ tenantId, appointmentId, phone, reason });
    return { id: appointmentId, cancellation: { refundAmount: 50000, refundStatus: 'pending' } };
  };
});

test.afterEach(() => {
  dbService.connect = originals.connect;
  dbService.markMessageProcessed = originals.markMessageProcessed;
  dbService.getConversation = originals.getConversation;
  dbService.upsertConversation = originals.upsertConversation;
  dbService.clearContext = originals.clearContext;
  whatsappService.sendMessage = originals.sendMessage;
  roleService.resolve = originals.resolve;
  reservaYaApi.getDirectory = originals.getDirectory;
  reservaYaApi.getTenantBySlug = originals.getTenantBySlug;
  reservaYaApi.getClientHistory = originals.getClientHistory;
  reservaYaApi.cancelAppointmentByBot = originals.cancelAppointmentByBot;
});

async function send(text) {
  await orchestrator.handleIncoming({
    from: WA,
    messageBody: text,
    userName: 'Ana',
    messageId: `msg-${Math.random()}`,
    messageType: 'text',
  });
}

test('mis reservas numera las citas y permite elegir cancelar una', async () => {
  await send('mis reservas');
  assert.match(sent.at(-1), /cancelar 1/);
  assert.equal(store.get(PHONE).context.flow, 'cancel');
  assert.equal(store.get(PHONE).context.items[0].appointmentId, APPOINTMENT.id);

  await send('cancelar 1');
  assert.match(sent.at(-1), /¿Cancelar \*Corte — Barber Estilo\*\?/);
  assert.equal(store.get(PHONE).context.item.appointmentId, APPOINTMENT.id);
});

test('confirma la cancelación y reporta la devolución al método original', async () => {
  await send('mis reservas');
  await send('cancelar 1');
  await send('sí');

  assert.deepEqual(cancelled, [
    {
      tenantId: 't1',
      appointmentId: APPOINTMENT.id,
      phone: '+573001112233',
      reason: 'Cancelada desde WhatsApp',
    },
  ]);
  assert.match(sent.at(-1), /devolución al método de pago original/);
  assert.equal(store.get(PHONE).context, undefined);
});

test('un dueño del negocio también cancela sus citas desde WhatsApp', async () => {
  store.get(PHONE).role = 'owner';

  await send('mis reservas');
  await send('cancelar 1');
  await send('sí');

  assert.equal(cancelled.length, 1);
  assert.match(sent.at(-1), /cancelé tu cita/);
});

test('fuera de la ventana no cancela y deriva la devolución con estudio a la plataforma', async () => {
  reservaYaApi.cancelAppointmentByBot = async () => {
    const err = new Error('fuera de ventana');
    err.response = { data: { error: { code: 'OUTSIDE_CANCELLATION_WINDOW' } } };
    throw err;
  };

  await send('mis reservas');
  await send('cancelar 1');
  await send('sí');

  assert.match(sent.at(-1), /devolución con estudio.*plataforma/);
  assert.equal(store.get(PHONE).context, undefined);
});

test('una cita ajena indica que no aparece con el número y no muestra el error genérico', async () => {
  reservaYaApi.cancelAppointmentByBot = async () => {
    const err = new Error('forbidden');
    err.response = { data: { error: { code: 'FORBIDDEN' } } };
    throw err;
  };

  await send('mis reservas');
  await send('cancelar 1');
  await send('sí');

  assert.match(sent.at(-1), /No encontré esa cita con tu número/);
  assert.doesNotMatch(sent.at(-1), /No pudimos cancelar la cita/);
});

test('pedir mis reservas durante la confirmación vuelve a listar sin cancelar', async () => {
  await send('mis reservas');
  await send('cancelar 1');
  await send('mis reservas');

  assert.match(sent.at(-1), /Para cancelar una cita disponible/);
  assert.equal(cancelled.length, 0);
  assert.equal(store.get(PHONE).context.items.length, 1);
});

test('rechaza un número que no está en la lista', async () => {
  await send('cancelar 9');
  assert.match(sent.at(-1), /No encontré esa cita/);
});
