/**
 * ReservaYa — Escaneo profundo de todas las colecciones buscando el usuario
 * mia007332@gmail.com por email, keycloak_user_id y teléfono.
 * SOLO LECTURA.
 *
 *   cd Codigo/Back && node scripts/scan-user-deep.mjs
 */
import 'dotenv/config';
import { MongoClient } from 'mongodb';

const IDENTIFIERS = [
  'mia007332@gmail.com',
  'c7808c75-8050-4436-9b33-7815e3221c58',
  '+573001180584',
  '573001180584',
  '3001180584',
];
const EMAIL = 'mia007332@gmail.com';

const uri = process.env.MONGODB_URI;
const m = uri.match(/^mongodb\+srv:\/\/([^:]+):([^@]+)@/);
const directUri = `mongodb://${encodeURIComponent(m[1])}:${encodeURIComponent(m[2])}@ac-xgdco1p-shard-00-00.bbi3bjt.mongodb.net:27017/reservaya?tls=true&authSource=admin&retryWrites=true&w=majority`;
const client = new MongoClient(directUri, { serverSelectionTimeoutMS: 15000 });

try {
  await client.connect();
  const db = client.db('reservaya');
  const names = (await db.listCollections().toArray()).map((c) => c.name);
  const report = {};
  for (const name of names) {
    const coll = db.collection(name);
    const total = await coll.countDocuments({});
    if (!total) { report[name] = { total: 0, matched: [] }; continue; }
    const matched = [];
    let scanned = 0;
    const cursor = coll.find({}, { batchSize: 500 });
    for await (const doc of cursor) {
      scanned++;
      if (scanned > 20000) break;
      const json = JSON.stringify(doc);
      const hit = IDENTIFIERS.find((id) => json.includes(id));
      if (hit) {
        matched.push({
          hit,
          _id: String(doc._id),
          tenant_id: doc.tenant_id ? String(doc.tenant_id) : undefined,
          brief: json.slice(0, 400),
        });
      }
    }
    report[name] = { total, scanned, matched };
  }
  console.log('=== REPORTE PROFUNDO ===');
  for (const [name, r] of Object.entries(report)) {
    const status = r.matched ? `** ${r.matched.length} COINCIDENCIA(S) **` : 'limpio';
    console.log(`[${name}] total=${r.total} → ${status}`);
    for (const d of r.matched ?? []) {
      console.log(`   _id=${d._id} tenant=${d.tenant_id ?? '-'} hit=${d.hit}`);
      console.log(`   ${d.brief}`);
    }
  }
} finally {
  await client.close();
}
