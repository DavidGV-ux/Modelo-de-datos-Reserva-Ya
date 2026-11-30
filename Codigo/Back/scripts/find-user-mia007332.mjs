/**
 * ReservaYa — Búsqueda (solo lectura) del usuario mia007332@gmail.com
 * en MongoDB Atlas y Keycloak.
 *
 * Uso:
 *   cd Codigo/Back && node ../find-user-mia007332.mjs
 */
import 'dotenv/config';
import { MongoClient } from 'mongodb';

const EMAIL = 'mia007332@gmail.com';
const PHONE_HINTS = ['573007332', '3007332'];

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI no definida en .env');
// Extraer credenciales de la URI SRV y conectarse a un host directo
// (la resolución SRV falla en esta red).
const m = uri.match(/^mongodb\+srv:\/\/([^:]+):([^@]+)@/);
if (!m) throw new Error('No se pudo parsear MONGODB_URI');
const [, user, pass] = m;
const directUri = `mongodb://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@ac-xgdco1p-shard-00-00.bbi3bjt.mongodb.net:27017,reservaya?tls=true&authSource=admin&retryWrites=true&w=majority`
  .replace(',reservaya', '');
const client = new MongoClient(directUri, { serverSelectionTimeoutMS: 15000, appName: 'reservaya-cluster' });

const issuer = process.env.OIDC_ISSUER ?? '';
const base = process.env.OIDC_ADMIN_BASE_URL ?? issuer.replace(/\/realms\/.*$/, '');
const realm = (issuer.split('/realms/')[1] ?? 'reserwaya').replace(/\/$/, '');
const clientId = process.env.OIDC_ADMIN_CLIENT_ID ?? '';
const clientSecret = process.env.OIDC_ADMIN_CLIENT_SECRET ?? '';

function mask(v, n = 4) {
  return String(v ?? '').slice(0, n) + '***';
}

console.log('MongoDB:', mask(uri, 35));
console.log('Keycloak base:', base, '| realm:', realm, '| client:', clientId);

let kcToken = null;
async function kcRequest(path, options = {}) {
  if (!kcToken) {
    const res = await fetch(`${base}/realms/${realm}/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });
    if (!res.ok) throw new Error(`Keycloak token failed (${res.status})`);
    const data = await res.json();
    kcToken = data.access_token;
  }
  return fetch(`${base}/admin/realms/${realm}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${kcToken}`, ...(options.headers ?? {}) },
  });
}

try {
  // ---------- MongoDB ----------
  await client.connect();
  const db = client.db('reservaya');
  const collections = await db.listCollections().toArray();
  const names = collections.map((c) => c.name);
  console.log('\nColecciones:', names.join(', '));

  const emailRe = new RegExp(EMAIL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const phoneRes = PHONE_HINTS.map((p) => new RegExp(p, 'i'));

  console.log('\n=== Coincidencias en MongoDB ===');
  for (const name of names) {
    const coll = db.collection(name);
    const sample = await coll.findOne({});
    if (!sample) continue;
    const fields = Object.keys(sample);
    const relevant = fields.filter((f) =>
      /email|mail|phone|user|profile|client|owner|identity|keycloak|contact/i.test(f),
    );
    if (!relevant.length) continue;
    const query = {
      $or: [
        ...relevant.map((f) => ({ [f]: emailRe })),
        ...relevant.flatMap((f) => phoneRes.map((re) => ({ [f]: re }))),
      ],
    };
    const docs = await coll.find(query).limit(20).toArray();
    if (docs.length) {
      console.log(`\n[${name}] ${docs.length} documento(s):`);
      for (const d of docs) {
        const summary = {};
        for (const f of relevant) {
          if (d[f] !== undefined && d[f] !== null && (typeof d[f] !== 'object' || Array.isArray(d[f])))
            summary[f] = typeof d[f] === 'object' ? JSON.stringify(d[f]).slice(0, 80) : d[f];
        }
        for (const f of ['_id', 'tenant_id', 'user_id', 'appointment_id', 'client_id']) {
          if (d[f] !== undefined) summary[f] = String(d[f]);
        }
        console.log('  ', JSON.stringify(summary));
      }
    }
  }

  // ---------- Keycloak ----------
  console.log('\n=== Búsqueda en Keycloak ===');
  const search = await kcRequest(`/users?email=${encodeURIComponent(EMAIL)}&exact=true`);
  if (!search.ok) {
    console.log('Keycloak búsqueda falló:', search.status, await search.text());
  } else {
    const users = await search.json();
    if (!users.length) {
      console.log('Sin usuarios con ese email exacto. Probando búsqueda parcial…');
      const partial = await kcRequest(`/users?search=${encodeURIComponent(EMAIL)}&max=10`);
      const pusers = partial.ok ? await partial.json() : [];
      console.log(pusers.length ? pusers.map((u) => ({ id: u.id, email: u.email, username: u.username })) : 'Sin resultados parciales.');
    } else {
      for (const u of users) {
        console.log('Usuario Keycloak:', { id: u.id, email: u.email, username: u.username, enabled: u.enabled });
        const groups = await kcRequest(`/users/${u.id}/groups`);
        if (groups.ok) console.log('  Grupos:', (await groups.json()).map((g) => g.name));
      }
    }
  }
} finally {
  await client.close();
}
