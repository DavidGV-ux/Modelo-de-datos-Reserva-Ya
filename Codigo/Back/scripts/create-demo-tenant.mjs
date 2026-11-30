import 'dotenv/config';
import { MongoClient, ObjectId } from 'mongodb';
const uri = process.env.MONGODB_URI;
const m = uri.match(/^mongodb\+srv:\/\/([^:]+):([^@]+)@/);
const directUri = `mongodb://${encodeURIComponent(m[1])}:${encodeURIComponent(m[2])}@ac-xgdco1p-shard-00-00.bbi3bjt.mongodb.net:27017/reservaya?tls=true&authSource=admin&retryWrites=true&w=majority`;
const client = new MongoClient(directUri, { serverSelectionTimeoutMS: 120000, connectTimeoutMS: 60000, socketTimeoutMS: 120000 });
await client.connect();
const db = client.db('reservaya');
const plan = await db.collection('plans').findOne({ code: 'basico' });
const now = new Date();
await db.collection('tenants').updateOne(
  { tenant_id: 'demo-cafe' },
  {
    $set: {
      tenant_id: 'demo-cafe',
      slug: 'demo-cafe',
      name: 'Café Demo',
      tagline: 'Espacio de prueba',
      description: 'Negocio de demostración para evidencias de seguridad',
      timezone: 'America/Bogota',
      currency: 'COP',
      country: 'CO',
      city: 'Tunja',
      category: 'bars_cafes',
      brand_color: '#2e7d32',
      plan_code: 'basico',
      plan_id: plan?._id,
      booking_status: 'active',
      version: 1,
      settings: {
        slot_granularity_minutes: 30,
        cancellation_tolerance_hours: 2,
        payment_timeout_minutes: 30,
        advance_payment_percentage: 30,
        preferred_notification_channel: 'whatsapp',
      },
      created_by: 'audit-script',
      updated_by: 'audit-script',
      created_at: now,
      updated_at: now,
      deleted_at: null,
    },
    $setOnInsert: { _id: new ObjectId() },
  },
  { upsert: true },
);
console.log('tenant demo-cafe creado');
await client.close();
