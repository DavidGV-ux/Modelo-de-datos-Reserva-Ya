/**
 * ReservaYa — Limpieza total de datos de prueba.
 *
 * Borra:
 *  - MongoDB `reservaya`: todos los documentos de TODAS las colecciones
 *    EXCEPTO `plans` (catálogo de referencia que necesita el alta de negocios).
 *  - MongoDB `reserva_ya_whatsapp`: toda la data del bot (conversaciones, estado).
 *  - Keycloak realm: todos los usuarios EXCEPTO el de correo `david@reserwaya.io`
 *    y excepto service accounts (los necesita la app para operar).
 *
 * Uso: cd Codigo/Back && node scripts/wipe-all-data.mjs
 */
import 'dotenv/config';
import { MongoClient } from 'mongodb';

const KEEP_KEYCLOAK_EMAILS = new Set(['david@reserwaya.io']);
const KEEP_MONGO_COLLECTIONS = new Set(['plans']);

const uri = process.env.MONGODB_URI;
const m = uri.match(/^mongodb\+srv:\/\/([^:]+):([^@]+)@/);
if (!m) throw new Error('No se pudo parsear MONGODB_URI');
const [, user, pass] = m;
const directUri =
  `mongodb://${encodeURIComponent(user)}:${encodeURIComponent(pass)}` +
  `@ac-xgdco1p-shard-00-00.bbi3bjt.mongodb.net:27017,` +
  `ac-xgdco1p-shard-00-01.bbi3bjt.mongodb.net:27017,` +
  `ac-xgdco1p-shard-00-02.bbi3bjt.mongodb.net:27017/` +
  `reservaya?replicaSet=atlas-p6rxne-shard-0&authSource=admin&retryWrites=true&w=majority&ssl=true`;

const client = new MongoClient(directUri, {
  serverSelectionTimeoutMS: 120000,
  connectTimeoutMS: 60000,
  socketTimeoutMS: 120000,
  waitQueueTimeoutMS: 120000,
});

async function wipeDatabase(dbName) {
  const db = client.db(dbName);
  const exists = await db.listCollections().toArray();
  if (!exists.length) {
    console.log(`\n[${dbName}] sin colecciones`);
    return;
  }
  console.log(`\n[${dbName}] limpiando ${exists.length} colección(es)...`);
  for (const c of exists) {
    const name = c.name;
    if (KEEP_MONGO_COLLECTIONS.has(name)) {
      const count = await db.collection(name).countDocuments({});
      console.log(`   = ${name}: ${count} documento(s) CONSERVADOS (datos de referencia)`);
      continue;
    }
    const before = await db.collection(name).countDocuments({});
    const res = await db.collection(name).deleteMany({});
    console.log(`   - ${name}: ${res.deletedCount} borrado(s) de ${before}`);
  }
}

async function wipeKeycloak() {
  const issuer = process.env.OIDC_ISSUER ?? '';
  const base = process.env.OIDC_ADMIN_BASE_URL ?? issuer.replace(/\/realms\/.*$/, '');
  const realm = (issuer.split('/realms/')[1] ?? 'reserwaya').replace(/\/$/, '');

  const tokenRes = await fetch(`${base}/realms/${realm}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.OIDC_ADMIN_CLIENT_ID ?? '',
      client_secret: process.env.OIDC_ADMIN_CLIENT_SECRET ?? '',
    }),
  });
  if (!tokenRes.ok) throw new Error(`Keycloak token falló (${tokenRes.status})`);
  const { access_token } = await tokenRes.json();
  const headers = { Authorization: `Bearer ${access_token}` };

  const listRes = await fetch(`${base}/admin/realms/${realm}/users?max=200`, { headers });
  if (!listRes.ok) throw new Error(`Keycloak list users falló (${listRes.status})`);
  const users = await listRes.json();

  console.log(`\n[Keycloak realm "${realm}"] ${users.length} usuario(s) encontrados`);
  for (const u of users) {
    if (u.serviceAccountClientId) {
      console.log(`   = ${u.username ?? u.id} CONSERVADO (service account de la app)`);
      continue;
    }
    if (u.email && KEEP_KEYCLOAK_EMAILS.has(u.email)) {
      console.log(`   = ${u.email} CONSERVADO (excluido por definición)`);
      continue;
    }
    const del = await fetch(`${base}/admin/realms/${realm}/users/${encodeURIComponent(u.id)}`, {
      method: 'DELETE',
      headers,
    });
    console.log(
      `   - ${u.email ?? u.username ?? u.id}: ${del.ok ? 'eliminado' : `ERROR ${del.status}`}`,
    );
  }
}

try {
  await client.connect();
  await wipeDatabase('reservaya');
  await wipeDatabase('reserva_ya_whatsapp');
  await wipeKeycloak();

  // Verificación final
  console.log('\n=== VERIFICACIÓN ===');
  for (const dbName of ['reservaya', 'reserva_ya_whatsapp']) {
    const db = client.db(dbName);
    const cols = await db.listCollections().toArray();
    for (const c of cols) {
      const n = await db.collection(c.name).countDocuments({});
      console.log(`  ${dbName}.${c.name}: ${n} documento(s)`);
    }
  }
} finally {
  await client.close();
}
