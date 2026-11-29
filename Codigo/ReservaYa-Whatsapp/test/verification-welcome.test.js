// test/verification-welcome.test.js - Al verificar desde WhatsApp, el usuario
// recibe la bienvenida en el mismo chat y el Back recibe su teléfono real.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.WHATSAPP_APP_SECRET = 'test-app-secret';
process.env.WHATSAPP_PHONE_ID = 'test-phone-id';

const config = require('../config');
const whatsappService = require('../Services/whatsappService');
const reservayaApi = require('../Services/reservaYaApi');
const app = require('../index');

function close(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function webhookBody(text) {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: '1520216522563392',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '573123054870', phone_number_id: config.whatsapp.phoneId },
          messages: [{ id: 'wamid.test', from: '573001234567', type: 'text', text: { body: text } }],
        },
      }],
    }],
  };
}

test('tras verify-code ok responde la bienvenida en el chat', async () => {
  const originals = {
    markRead: whatsappService.markRead,
    sendMessage: whatsappService.sendMessage,
    post: reservayaApi.client.post,
  };
  const sent = [];
  const posts = [];
  whatsappService.markRead = async () => {};
  whatsappService.sendMessage = async (to, body) => {
    sent.push({ to, body });
    return { ok: true };
  };
  reservayaApi.client.post = async (path, body, options) => {
    posts.push({ path, body, options });
    return { data: { ok: true } };
  };

  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const body = JSON.stringify(webhookBody('ReservaYa: verifica RY-abcdef123456'));
    const signature = `sha256=${crypto.createHmac('sha256', config.whatsapp.appSecret).update(body).digest('hex')}`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
      body,
    });

    assert.equal(response.status, 200);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].path, '/public/whatsapp/verify-code');
    assert.deepEqual(posts[0].body, { phone: '573001234567', verificationToken: 'RY-abcdef123456' });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, '573001234567');
    assert.match(sent[0].body, /✅ \*Cuenta verificada\*/);
  } finally {
    await close(server);
    whatsappService.markRead = originals.markRead;
    whatsappService.sendMessage = originals.sendMessage;
    reservayaApi.client.post = originals.post;
  }
});
