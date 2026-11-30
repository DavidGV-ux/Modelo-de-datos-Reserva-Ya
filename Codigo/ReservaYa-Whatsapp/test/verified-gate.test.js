// test/verified-gate.test.js - El bot solo atiende a números verificados o de negocio.
const test = require('node:test');
const assert = require('node:assert/strict');

const dbService = require('../Services/dbService');
const whatsappService = require('../Services/whatsappService');
const reservaYaApi = require('../Services/reservaYaApi');
const roleService = require('../Services/roleService');
const orchestrator = require('../Services/orchestrator');

const WA = '573001112233';

let originals;
let sent;
let created;
let store;

test.beforeEach(() => {
  originals = {
    connect: dbService.connect,
    markMessageProcessed: dbService.markMessageProcessed,
    getConversation: dbService.getConversation,
    upsertConversation: dbService.upsertConversation,
    sendMessage: whatsappService.sendMessage,
    resolve: roleService.resolve,
    createAppointment: reservaYaApi.createAppointment,
  };
  sent = [];
  created = [];
  store = new Map();
  dbService.connect = async () => {};
  dbService.markMessageProcessed = async () => false;
  dbService.getConversation = async (phone) => store.get(phone) ?? null;
  dbService.upsertConversation = async (phone, patch) => {
    store.set(phone, { ...(store.get(phone) ?? { phone }), ...patch });
  };
  whatsappService.sendMessage = async (_to, body) => {
    sent.push(body);
    return { ok: true };
  };
  reservaYaApi.createAppointment = async (_tenantId, payload) => {
    created.push(payload);
    return { replay: false, appointment: { id: 'a1' }, intent: { advanceAmount: 0 } };
  };
});

test.afterEach(() => {
  dbService.connect = originals.connect;
  dbService.markMessageProcessed = originals.markMessageProcessed;
  dbService.getConversation = originals.getConversation;
  dbService.upsertConversation = originals.upsertConversation;
  whatsappService.sendMessage = originals.sendMessage;
  roleService.resolve = originals.resolve;
  reservaYaApi.createAppointment = originals.createAppointment;
});

async function send() {
  await orchestrator.handleIncoming({
    from: WA,
    messageBody: 'hola',
    userName: 'Ana',
    messageId: `msg-${Math.random()}`,
    messageType: 'text',
  });
}

test('un número sin verificar solo recibe el aviso de registro', async () => {
  roleService.resolve = async () => ({ role: null, phone: `+${WA}`, verified: false });

  await send();

  assert.equal(sent.length, 1);
  assert.match(sent[0], /cuenta verificada/);
  assert.equal(created.length, 0);
  assert.equal(store.size, 0);
});

test('un número de negocio dado de alta puede seguir usando el bot', async () => {
  roleService.resolve = async () => ({ role: 'owner', phone: `+${WA}`, verified: false });

  await send();

  assert.match(sent.join('\n'), /canal oficial de WhatsApp/);
});
