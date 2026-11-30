import 'dotenv/config';
import { MongoClient } from 'mongodb';
const uri = process.env.MONGODB_URI;
const m = uri.match(/^mongodb\+srv:\/\/([^:]+):([^@]+)@/);
const directUri = `mongodb://${encodeURIComponent(m[1])}:${encodeURIComponent(m[2])}@ac-xgdco1p-shard-00-00.bbi3bjt.mongodb.net:27017,ac-xgdco1p-shard-00-01.bbi3bjt.mongodb.net:27017,ac-xgdco1p-shard-00-02.bbi3bjt.mongodb.net:27017/reservaya?replicaSet=atlas-p6rxne-shard-0&authSource=admin&retryWrites=true&w=majority&ssl=true`;
const client = new MongoClient(directUri, { serverSelectionTimeoutMS: 120000, connectTimeoutMS: 60000, socketTimeoutMS: 120000 });
await client.connect();
const db = client.db('reservaya');
const before = await db.collection('pending_registrations').countDocuments({});
const res = await db.collection('pending_registrations').deleteMany({});
console.log(`pending_registrations: ${res.deletedCount} borrado(s) (había ${before})`);
// Verificación global
for (const c of await db.listCollections().toArray()) {
  const n = await db.collection(c.name).countDocuments({});
  if (c.name !== 'plans' && n > 0) console.log(`  AVISO: ${c.name} tiene ${n} docs`);
}
console.log('Limpieza OK');
await client.close();
