import 'dotenv/config';
import { MongoClient } from 'mongodb';
const uri = process.env.MONGODB_URI;
const m = uri.match(/^mongodb\+srv:\/\/([^:]+):([^@]+)@/);
const directUri = `mongodb://${encodeURIComponent(m[1])}:${encodeURIComponent(m[2])}@ac-xgdco1p-shard-00-00.bbi3bjt.mongodb.net:27017/reservaya?tls=true&authSource=admin&retryWrites=true&w=majority`;
const client = new MongoClient(directUri, { serverSelectionTimeoutMS: 60000, connectTimeoutMS: 60000 });
await client.connect();
const db = client.db('reservaya');
for (const name of ['pending_registrations', 'user_profiles']) {
  const indexes = await db.collection(name).indexes();
  console.log(`\n[${name}]`);
  for (const i of indexes) {
    console.log('  ', i.name, JSON.stringify(i.key), i.expireAfterSeconds !== undefined ? `expireAfterSeconds=${i.expireAfterSeconds}` : '', i.unique ? 'unique' : '');
  }
}
await client.close();
