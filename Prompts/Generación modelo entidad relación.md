<img src="https://r2cdn.perplexity.ai/pplx-full-logo-primary-dark%402x.png" style="height:64px;margin-right:32px"/>

# Hola, revisa este diagrama entidad relación, revisa que se puede mejorar, se objetivo, refuta lo refutable.

Arquitectura de Datos y Diseño Técnico: ReservaYa
Este documento presenta el diseño de base de datos orientado a MongoDB Atlas, la estructuración del motor anti-cruce en AWS Lambda (Node.js), la implementación de la colección inmutable Ledger y la política de respaldos automatizados mediante Amazon EventBridge y Cloudflare R2.

1. Modelo Entidad-Relación (MongoDB Atlas / Multi-Tenant)
Para cumplir con el aislamiento estricto de datos por tenant (RN-1.2), cada colección en MongoDB Atlas incluye obligatoriamente el campo tenant_id. Se han diseñado índices compuestos únicos para garantizar el motor anti-cruce a nivel de base de datos (RN-1.1, RF-1.2).

A. Colección tenants
\_id: ObjectId (Primary Key)
tenant_id: String (Indexed, Unique) - Identificador único de negocio.
name: String - Nombre comercial.
timezone: String - Zona horaria configurada (ej. America/Bogota).
currency: String - Moneda activa (COP, USD).
settings: Object (Tolerancia de cancelación, anticipo %, canales de notificación).
B. Colección services (Catálogo)
\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
name: String - Nombre del servicio.
duration_minutes: Number - Duración estimada.
price: Number - Costo en la moneda del tenant.
active: Boolean - Estado del servicio.
C. Colección professionals (Recursos)
\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
name: String - Nombre del profesional.
services_ids: Array - Servicios habilitados para este recurso.
schedule: Object - Horarios laborales configurados por día de la semana.
D. Colección appointments (Citas y Motor Anti-Cruce)
\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
professional_id: ObjectId (Indexed)
client_info: Object (Nombre, teléfono/correo, aceptación de Habeas Data con timestamp).
service_id: ObjectId
start_time: ISODate (Almacenado estrictamente en UTC)
end_time: ISODate (UTC)
status: String (pending_payment, confirmed, completed, no_show, cancelled)
payment_reference: String - Referencia de la pasarela (PayU/Wompi)
Índice Compuesto Único Anti-Cruce:
db.appointments.createIndex({ tenant_id: 1, professional_id: 1, start_time: 1, end_time: 1 }, { unique: true })
Este índice garantiza a nivel de motor de base de datos que no existan superposiciones de horario para un mismo recurso.
2\. Desarrollo de AWS Lambdas en Node.js
A. Lambda de Gestión de Catálogo y Horarios
Expuesta a través de AWS API Gateway, gestiona la lectura y escritura validando el aislamiento por tenant_id extraído del token de autorización (Keycloak).

JavaScript
// Cómputo del catálogo y validación de tenant
const { MongoClient } = require('mongodb');
const client = new MongoClient(process.env.MONGO_URI);

exports.handler = async (event) => {
try {
const tenantId = event.requestContext.authorizer.tenant_id; // Validación RNF-03
const db = client.db('reservaya');

```
    const services = await db.collection('services').find({ tenant_id: tenantId, active: true }).toArray();
    
    return {
        statusCode: 200,
        body: JSON.stringify(services),
    };
} catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
}
```

};

B. Lambda del Motor Anti-Cruce y Reservas
Intercepta la solicitud de agendamiento y valida la disponibilidad antes de insertar en la colección de citas o solicitar el pago del anticipo.

JavaScript
exports.handler = async (event) => {
const body = JSON.parse(event.body);
const { tenant_id, professional_id, start_time, end_time } = body;
const db = client.db('reservaya');

```
// Validación explícita de solapamiento de horarios (RF-1.2, RN-1.1)
const overlap = await db.collection('appointments').findOne({
    tenant_id,
    professional_id,
    status: { $in: ['confirmed', 'pending_payment'] },
    $or: [
        { start_time: { $lt: new Date(end_time), $gte: new Date(start_time) } },
        { end_time: { $gt: new Date(start_time), $lte: new Date(end_time) } },
        { start_time: { $lte: new Date(start_time) }, end_time: { $gte: new Date(end_time) } }
    ]
});

if (overlap) {
    return {
        statusCode: 409,
        body: JSON.stringify({ message: "Horario no disponible. Conflicto de superposición detectado." })
    };
}

// Inserción en estado pendiente de pago
const result = await db.collection('appointments').insertOne({
    tenant_id,
    professional_id,
    start_time: new Date(start_time),
    end_time: new Date(end_time),
    status: 'pending_payment',
    client_info: body.client_info,
    created_at: new Date()
});

return {
    statusCode: 201,
    body: JSON.stringify({ appointment_id: result.insertedId, message: "Bloqueo temporal exitoso. Proceda al pago." })
};
```

};

3. Colección Ledger Inmutable (Append-Only)
Para asentar toda transacción virtual o física y garantizar trazabilidad financiera (RNF-19), se implementa una colección de tipo Append-Only (sin operaciones de update ni delete permitidas a nivel de aplicación).

Estructura de documentos en la colección ledger:
\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
transaction_id: String (UUID único)
appointment_id: ObjectId (Referencia a la cita)
type: String (virtual_advance, physical_attendance_commission, payout_weekly, refund)
amount: Number (Positivo para ingresos/créditos, negativo para comisiones o deudas)
currency: String
status: String (settled, pending, reversed)
timestamp: ISODate (Inmutable)
4\. Automatización de Respaldos con EventBridge y Cloudflare R2
Para exportar los respaldos periódicos de MongoDB Atlas hacia Cloudflare R2 (eliminando costos de salida de AWS), se utiliza una regla programada en Amazon EventBridge que activa una Lambda de respaldo.

Regla de EventBridge (Cron Expression):

Frecuencia configurada: cron(0 2 * * ? \*) (Ejecución diaria a las 02:00 AM UTC).
Lambda de Respaldo (export-backup-r2):

Ejecuta un comando de volcado lógico de MongoDB Atlas (mongodump).
Comprime el resultado en un archivo .tar.gz.
Utiliza el SDK de AWS (@aws-sdk/client-s3) configurado con el endpoint personalizado de Cloudflare R2 (https://\<ACCOUNT_ID>.r2.cloudflarestorage.com) para almacenar el respaldo de forma segura y económica.

He revisado el diseño completo (colecciones, índices, Lambdas y backup). La arquitectura general es sólida y coherente con un patrón multi-tenant, pero hay **una afirmación central que es falsa** y varios puntos que requieren corrección técnica antes de llevarlo a producción.

## Refutación principal: el índice único NO impide cruces de horario

El documento afirma que el índice `{ tenant_id, professional_id, start_time, end_time }` con `unique: true` "garantiza a nivel de motor de base de datos que no existan superposiciones de horario". Esto es incorrecto.

Un índice único en MongoDB solo rechaza documentos con la **combinación exacta** de esos cuatro valores. Dos citas para el mismo profesional con horarios distintos (ej. 10:00–11:00 y 10:30–11:30) tienen `start_time` y `end_time` diferentes, así que el índice las deja pasar sin problema, aunque se superpongan. MongoDB no soporta *exclusion constraints* sobre rangos (algo que sí existe en PostgreSQL con `EXCLUDE USING gist`). La única protección real contra el cruce en este diseño es la consulta `findOne` con `$or` dentro de la Lambda, es decir, una validación **a nivel de aplicación**, no de base de datos.

Eso lleva al problema más grave: **condición de carrera (race condition)**. El patrón "verificar disponibilidad → luego insertar" (`findOne` seguido de `insertOne`) no es atómico. Si dos usuarios reservan el mismo slot casi simultáneamente, ambas solicitudes pueden pasar el `findOne` antes de que cualquiera haya insertado, y las dos citas quedarán creadas en conflicto — exactamente el escenario que el "motor anti-cruce" (RN-1.1) pretende evitar.

**Formas de corregirlo de verdad:**

- Modelar disponibilidad por slots discretos (ej. bloques de 15 min) e insertar, dentro de una transacción de MongoDB, un documento por cada slot ocupado con un índice único `{tenant_id, professional_id, slot_start}`. Si algún slot ya existe, la transacción falla atómicamente y sí hay garantía real de la base de datos.
- Usar transacciones multi-documento de MongoDB (`session.withTransaction`) con `readConcern: "snapshot"` y `writeConcern: "majority"` para que la verificación y la inserción ocurran de forma aislada.
- Alternativamente, un lock distribuido (ej. Redis con TTL) por `(professional_id, franja horaria)` antes de tocar Mongo, aunque esto añade una dependencia externa.

Sin uno de estos ajustes, el sistema seguirá siendo vulnerable a doble reserva bajo carga concurrente, que es precisamente el riesgo de negocio que un motor de reservas no puede permitirse.

## Otras observaciones técnicas

**Terminología**: llamarlo "Modelo Entidad-Relación" es impreciso. MongoDB es un motor documental sin integridad referencial ni relaciones formales (no hay FKs, joins reales ni constraints entre colecciones); lo que se presenta es un **esquema de documentos denormalizado**. Vale la pena renombrar la sección para no generar confusión con quien evalúe el proyecto desde una óptica relacional.

**Ledger "inmutable" sin enforcement real**: el documento dice que no se permiten `update`/`delete` "a nivel de aplicación", pero eso depende de que el código de todos los servicios se comporte bien — no es una garantía técnica. Para que sea realmente append-only, se debe crear en Atlas un **rol de base de datos personalizado** que solo otorgue permisos `insert` y `find` sobre `ledger`, sin `update`/`remove`, aplicado al usuario que usan las Lambdas. Eso sí es una garantía a nivel de motor.

**Idempotencia faltante en el Ledger**: no hay índice único sobre `transaction_id`. Si una Lambda se reintenta (comportamiento normal de AWS Lambda con "at-least-once delivery" en varios triggers), podría duplicar un asiento contable. Se recomienda `db.ledger.createIndex({transaction_id:1}, {unique:true})`.

**Conexión Mongo en Lambda**: declarar `MongoClient` fuera del handler es correcto para reutilizar conexiones en warm starts, pero no se ve `await client.connect()` gestionado explícitamente ni se limita `maxPoolSize`. Con alta concurrencia, cada instancia de Lambda abre su propio pool y se puede agotar el límite de conexiones de Atlas (especialmente en tiers M0/M10). Conviene fijar `maxPoolSize` bajo (ej. 1–2) por función y considerar el límite de concurrencia reservada de Lambda o Atlas Data API para picos.

**Backup vía `mongodump` en Lambda**: el runtime de Lambda no trae `mongodump` instalado; hace falta empaquetarlo como **Lambda Layer** (binario estático de MongoDB Database Tools). Además, el `/tmp` de Lambda tiene por defecto 512 MB (configurable hasta 10 GB) y el timeout máximo es 15 minutos — ambos límites deben validarse contra el tamaño real de la base antes de escalar el negocio, o el respaldo empezará a fallar silenciosamente en producción.

**Falta de colección `clients`**: al guardar `client_info` embebido en cada cita, un mismo cliente recurrente genera datos duplicados y no hay forma barata de consultar su historial, no-shows acumulados o hacer CRM/marketing. Vale la pena una colección `clients` referenciada por hash de teléfono/correo + `tenant_id`, sin romper el aislamiento multi-tenant.

## Lo que sí está bien resuelto

- El expresión cron `cron(0 2 * * ? *)` es sintácticamente válida para EventBridge (6 campos, con `?` en día-de-semana como exige AWS cuando se usa `*` en día-de-mes).[^1_1]
- Usar Cloudflare R2 para backups evita los costos de egreso de datos de AWS, lo cual es una decisión de costos correcta y bien fundamentada.
- El manejo de `active: Boolean` en `services` en vez de borrado físico es buena práctica dado que Mongo no tiene FKs que impidan referencias huérfanas.
- Almacenar `start_time`/`end_time` estrictamente en UTC es la práctica correcta quitando ambigüedad de zonas horarias por tenant.

En resumen: la base documental, el aislamiento por `tenant_id` y la estrategia de backup están bien planteados, pero el punto que hay que corregir antes de avanzar es el "motor anti-cruce" — tal como está descrito, no es una garantía de base de datos sino una validación de aplicación con condición de carrera real.

<span style="display:none">[^1_10][^1_11][^1_12][^1_13][^1_14][^1_15][^1_2][^1_3][^1_4][^1_5][^1_6][^1_7][^1_8][^1_9]</span>

<div align="center">⁂</div>

[^1_1]: https://docs.aws.amazon.com/en_us/eventbridge/latest/userguide/eb-scheduled-rule-pattern.html

[^1_2]: https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-scheduled-rule-pattern.html

[^1_3]: https://docs.aws.amazon.com/he_il/eventbridge/latest/userguide/eb-scheduled-rule-pattern.md

[^1_4]: https://docs.aws.amazon.com/scheduler/latest/UserGuide/schedule-types.html

[^1_5]: https://cronuru.com/dialects/eventbridge

[^1_6]: https://dev-brains-ai.com/blog/cron-expressions-aws-eventbridge-lambda

[^1_7]: https://cronwizard.com/aws-eventbridge-cron

[^1_8]: https://devpane.tools/cron/aws-eventbridge-cron

[^1_9]: https://capytoolkit.com/tools/developer/cron-parser/aws-eventbridge-cron-format/

[^1_10]: https://cronread.com/blog/aws-eventbridge-cron-expression-guide

[^1_11]: https://www.webuildup.live/2026/04/scheduling-aws-lambda-with-eventbridge.html

[^1_12]: https://dev.to/arenasbob2024cell/cron-expressions-explained-from-basics-to-advanced-scheduling-215n

[^1_13]: https://cronpreview.com/dialect/aws-eventbridge

[^1_14]: https://crontools.dev/aws-eventbridge-cron

[^1_15]: https://chat2db.ai/resources/blog/aws-cron-expressions-eventbridge


---

# Vuelve a revisar, pero ahora te entrego estos documentos que incluyen requisitos funcionales y no funcionales además de las reglas del negocio y demás, pero no olvides que estas son las tecnologías seleccionadas:


Documento de Arquitectura y Ruta de Implementación: ReservaYa
Este documento define la arquitectura distribuida serverless, el stack tecnológico y la ruta de desarrollo para la plataforma multi-tenant de reservas, incorporando almacenamiento optimizado en costos y el flujo integral de pagos.

1. Stack Tecnológico
Frontend (Portal y Panel): Angular. Diseño web responsive bilingüe (español/inglés) con URLs públicas indexables por motor de búsqueda, priorizando web sobre aplicación nativa en esta fase.
Backend Core: Node.js desplegado en funciones AWS Lambda para garantizar escalabilidad independiente del tráfico.
Base de Datos: MongoDB Atlas. Colecciones principales con el campo obligatorio tenant_id para garantizar aislamiento de datos. Incorpora un diseño inmutable (append-only) para el registro de transacciones financieras.
Autenticación y Autorización: Keycloak. Gestión de identidades, administración de tenants y control de acceso basado en roles (Dueño, Profesional, Cliente, Administrador).
Inteligencia Artificial y Mensajería: Integración de WhatsApp Business API con Amazon SQS como cola de mensajes, procesada asíncronamente por una Lambda independiente que utiliza Groq para interpretar intenciones de reserva mediante lenguaje natural.
Notificaciones de Respaldo: Resend (Email/SMS) como canal secundario ante fallos de conectividad con Meta.
Pagos y Recaudo: PayU o Wompi integrados a través de una interfaz abstracta (plug-and-play).
Almacenamiento y Respaldos: Cloudflare R2 (compatible con API S3) para almacenar copias de seguridad y logs de auditoría, eliminando los costos de transferencia de salida de AWS.
2. Flujo de Datos y Operación
A. Flujo del Sitio Web (Panel Administrativo y Portal Cliente)

El cliente accede al portal público del negocio.
Keycloak valida los roles para usuarios registrados o permite el flujo de reserva como invitado.
El frontend en Angular se comunica con la API Gateway de AWS, invocando la Lambda Core.
La Lambda valida la disponibilidad en MongoDB evitando superposiciones de horario.
El cliente acepta explícitamente las políticas de Habeas Data y procede al pago del anticipo mediante PayU/Wompi.
B. Flujo del Asistente de WhatsApp

El cliente envía un mensaje al número del negocio; el Webhook de Meta lo reenvía a AWS API Gateway.
El mensaje se encola inmediatamente en Amazon SQS y se responde a Meta con un código HTTP 200.
La Lambda de IA (Groq) consume el mensaje, consulta disponibilidad y genera un enlace de pago único de PayU/Wompi que envía por el chat.
Al aprobarse el pago, la pasarela notifica vía Webhook al sistema, que confirma la cita y envía el comprobante por WhatsApp.
C. Flujo de Pagos, Comisiones y Saldo

Pagos Virtuales (Adelantados): Tras la aprobación de PayU/Wompi, el backend retiene la comisión de ReservaYa sobre el anticipo y acredita el saldo restante a favor del negocio.
Pagos Físicos (En sitio): La cita se agenda sin pago previo. Cuando el profesional marca el estado como "Asistió", el sistema calcula la comisión. Esta comisión se registra como saldo negativo (deuda) en el Ledger inmutable del negocio.
Liquidación (Cron Job): Semanalmente, un evento de AWS EventBridge cruza el saldo positivo de pagos virtuales contra la deuda de pagos físicos. Si el negocio acumula un saldo negativo excesivo durante semanas, el sistema suspende la recepción de nuevas reservas.
3\. Ruta de Implementación
Fase 1: Infraestructura e Identidad

Desplegar MongoDB Atlas y aplicar reglas de validación JSON para forzar la inclusión del tenant_id.
Configurar Keycloak (Realms, Roles) y preparar la automatización para el alta asistida de negocios.
Crear el bucket en Cloudflare R2 y generar las credenciales de API S3.
Fase 2: Core Serverless y Base de Datos Inmutable

Desarrollar Lambdas en Node.js para la gestión de catálogo, horarios y el motor anti-cruce.
Implementar la colección Ledger inmutable para asentar toda transacción virtual o física.
Configurar reglas en EventBridge para extraer respaldos periódicos hacia Cloudflare R2.
Fase 3: Desarrollo Web y Pasarela

Construir el portal del cliente en Angular limitando el flujo a un máximo de 3 pasos para agendar.
Integrar los Webhooks de PayU/Wompi para automatizar la confirmación de pagos y cálculo de comisiones.
Fase 4: IA Distribuida y Mensajería

Configurar Amazon SQS y enlazarlo con los webhooks de la API de Meta.
Desarrollar la Lambda procesadora con Groq para la gestión conversacional y emisión de enlaces de cobro.

Esquema planteado:
Arquitectura de Datos y Diseño Técnico: ReservaYa
Este documento presenta el diseño de base de datos orientado a MongoDB Atlas, la estructuración del motor anti-cruce en AWS Lambda (Node.js), la implementación de la colección inmutable Ledger y la política de respaldos automatizados mediante Amazon EventBridge y Cloudflare R2.

1. Modelo Entidad-Relación (MongoDB Atlas / Multi-Tenant)
Para cumplir con el aislamiento estricto de datos por tenant (RN-1.2), cada colección en MongoDB Atlas incluye obligatoriamente el campo tenant_id. Se han diseñado índices compuestos únicos para garantizar el motor anti-cruce a nivel de base de datos (RN-1.1, RF-1.2).

A. Colección tenants
\_id: ObjectId (Primary Key)
tenant_id: String (Indexed, Unique) - Identificador único de negocio.
name: String - Nombre comercial.
timezone: String - Zona horaria configurada (ej. America/Bogota).
currency: String - Moneda activa (COP, USD).
settings: Object (Tolerancia de cancelación, anticipo %, canales de notificación).
B. Colección services (Catálogo)
\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
name: String - Nombre del servicio.
duration_minutes: Number - Duración estimada.
price: Number - Costo en la moneda del tenant.
active: Boolean - Estado del servicio.
C. Colección professionals (Recursos)
\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
name: String - Nombre del profesional.
services_ids: Array - Servicios habilitados para este recurso.
schedule: Object - Horarios laborales configurados por día de la semana.
D. Colección appointments (Citas y Motor Anti-Cruce)
\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
professional_id: ObjectId (Indexed)
client_info: Object (Nombre, teléfono/correo, aceptación de Habeas Data con timestamp).
service_id: ObjectId
start_time: ISODate (Almacenado estrictamente en UTC)
end_time: ISODate (UTC)
status: String (pending_payment, confirmed, completed, no_show, cancelled)
payment_reference: String - Referencia de la pasarela (PayU/Wompi)
Índice Compuesto Único Anti-Cruce:
db.appointments.createIndex({ tenant_id: 1, professional_id: 1, start_time: 1, end_time: 1 }, { unique: true })
Este índice garantiza a nivel de motor de base de datos que no existan superposiciones de horario para un mismo recurso.
2\. Desarrollo de AWS Lambdas en Node.js
A. Lambda de Gestión de Catálogo y Horarios
Expuesta a través de AWS API Gateway, gestiona la lectura y escritura validando el aislamiento por tenant_id extraído del token de autorización (Keycloak).

JavaScript
// Cómputo del catálogo y validación de tenant
const { MongoClient } = require('mongodb');
const client = new MongoClient(process.env.MONGO_URI);

exports.handler = async (event) => {
try {
const tenantId = event.requestContext.authorizer.tenant_id; // Validación RNF-03
const db = client.db('reservaya');

```
    const services = await db.collection('services').find({ tenant_id: tenantId, active: true }).toArray();
    
    return {
        statusCode: 200,
        body: JSON.stringify(services),
    };
} catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
}
```

};

B. Lambda del Motor Anti-Cruce y Reservas
Intercepta la solicitud de agendamiento y valida la disponibilidad antes de insertar en la colección de citas o solicitar el pago del anticipo.

JavaScript
exports.handler = async (event) => {
const body = JSON.parse(event.body);
const { tenant_id, professional_id, start_time, end_time } = body;
const db = client.db('reservaya');

```
// Validación explícita de solapamiento de horarios (RF-1.2, RN-1.1)
const overlap = await db.collection('appointments').findOne({
    tenant_id,
    professional_id,
    status: { $in: ['confirmed', 'pending_payment'] },
    $or: [
        { start_time: { $lt: new Date(end_time), $gte: new Date(start_time) } },
        { end_time: { $gt: new Date(start_time), $lte: new Date(end_time) } },
        { start_time: { $lte: new Date(start_time) }, end_time: { $gte: new Date(end_time) } }
    ]
});

if (overlap) {
    return {
        statusCode: 409,
        body: JSON.stringify({ message: "Horario no disponible. Conflicto de superposición detectado." })
    };
}

// Inserción en estado pendiente de pago
const result = await db.collection('appointments').insertOne({
    tenant_id,
    professional_id,
    start_time: new Date(start_time),
    end_time: new Date(end_time),
    status: 'pending_payment',
    client_info: body.client_info,
    created_at: new Date()
});

return {
    statusCode: 201,
    body: JSON.stringify({ appointment_id: result.insertedId, message: "Bloqueo temporal exitoso. Proceda al pago." })
};
```

};

3. Colección Ledger Inmutable (Append-Only)
Para asentar toda transacción virtual o física y garantizar trazabilidad financiera (RNF-19), se implementa una colección de tipo Append-Only (sin operaciones de update ni delete permitidas a nivel de aplicación).

Estructura de documentos en la colección ledger:
\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
transaction_id: String (UUID único)
appointment_id: ObjectId (Referencia a la cita)
type: String (virtual_advance, physical_attendance_commission, payout_weekly, refund)
amount: Number (Positivo para ingresos/créditos, negativo para comisiones o deudas)
currency: String
status: String (settled, pending, reversed)
timestamp: ISODate (Inmutable)
4\. Automatización de Respaldos con EventBridge y Cloudflare R2
Para exportar los respaldos periódicos de MongoDB Atlas hacia Cloudflare R2 (eliminando costos de salida de AWS), se utiliza una regla programada en Amazon EventBridge que activa una Lambda de respaldo.

Regla de EventBridge (Cron Expression):

Frecuencia configurada: cron(0 2 * * ? \*) (Ejecución diaria a las 02:00 AM UTC).
Lambda de Respaldo (export-backup-r2):

Ejecuta un comando de volcado lógico de MongoDB Atlas (mongodump).
Comprime el resultado en un archivo .tar.gz.
Utiliza el SDK de AWS (@aws-sdk/client-s3) configurado con el endpoint personalizado de Cloudflare R2 (https://\<ACCOUNT_ID>.r2.cloudflarestorage.com) para almacenar el respaldo de forma segura y económica.

Lista en párrafos cortos las mejoras refutando errores y demás.

He cruzado el esquema técnico con el SRS completo (requisitos funcionales, no funcionales y reglas de negocio) y aparecen varias inconsistencias concretas, además de las que ya señalé sobre el índice único. Van en párrafos cortos, agrupadas por severidad.

## Lo que sigue siendo el problema más grave

El índice único `{tenant_id, professional_id, start_time, end_time}` no impide solapamientos, solo bloquea duplicados exactos. Esto ahora es más grave de lo que parecía: **RNF-02 exige explícitamente rechazar el 100% de las reservas solapadas con menos de 2 segundos de respuesta ante 2 solicitudes simultáneas**. El patrón actual (`findOne` seguido de `insertOne`) tiene una ventana de carrera donde dos solicitudes simultáneas pasan la validación antes de que cualquiera inserte. Es decir, el diseño actual **no puede certificar el cumplimiento de RNF-02** tal como está redactado; necesita slots discretos con índice único real o una transacción con `session.withTransaction` para que la verificación y la inserción sean atómicas.[^2_1]

La Lambda de catálogo no valida si `event.requestContext.authorizer.tenant_id` viene vacío o indefinido; si el token no trae `tenant_id`, el código sigue ejecutando la consulta y devuelve 200 con un arreglo vacío, en vez de rechazar con 400/401. Eso contradice directamente **RNF-03**, que exige rechazar el 100% de solicitudes sin `tenant_id` válido. Falta una validación explícita al inicio del handler.[^2_1]

## Alcance: el flujo de liquidación se adelanta a fases futuras

El SRS declara **expresamente fuera de alcance de Fase 1** "la liquidación semanal automatizada a cuenta bancaria y la gestión de saldo negativo del negocio" (sección 1.2, Alcance del producto). Sin embargo, el "Flujo C" del documento de arquitectura describe un cron semanal de EventBridge que cruza saldos, calcula deuda y **suspende la recepción de reservas** por saldo negativo excesivo (esto corresponde a RN-5.7, RN-5.8 y RN-5.9, todas marcadas como pendientes de definición o fuera de Fase 1 en el SRS). El propio SRS aclara que estos puntos deben quedar "considerados en el diseño para no requerir reescritura", no implementados ya. Recomiendo separar claramente: construir la estructura del Ledger y el cálculo de comisión (eso sí es Fase 1, RF-4.5), pero dejar la transferencia bancaria real y la suspensión automática como diseño documentado, no como entregable de este semestre.[^2_1]

Falta el campo que sostiene **RN-5.1**: la comisión depende de "un modelo escalonado tipo freemium según el plan o volumen del negocio", pero la colección `tenants` no tiene ningún campo `plan` ni referencia a una tabla de tarifas. Sin eso, la Lambda anti-cruce/reservas no tiene de dónde leer qué porcentaje de comisión aplicar a cada tenant.[^2_1]

## Vacíos frente a reglas de negocio específicas

**RN-2.1** exige que un servicio eliminado del catálogo no invalide compromisos ya adquiridos bajo el precio y duración vigentes al momento de la reserva. El esquema actual solo guarda `service_id` como referencia en `appointments`, sin copiar (`snapshot`) el precio ni la duración vigentes. Si el dueño edita el precio del servicio después, las citas antiguas mostrarían el precio nuevo, no el que el cliente aceptó. Se debe agregar `service_snapshot: {name, price, duration_minutes}` embebido en cada cita al momento de crearla.

**RNF-21** pide liberar automáticamente el horario si el pago no se aprueba dentro de un tiempo configurable (sugerido 15 minutos). El documento no incluye ningún mecanismo para esto: ni un índice TTL de MongoDB sobre `created_at` para citas en `pending_payment`, ni una Lambda programada que las expire. Sin esto, una cita jamás pagada bloquea el slot indefinidamente, violando la regla.[^2_1]

**RN-2.4** exige que al revocar el acceso de un profesional sus citas futuras se reasignen o cancelen notificando al cliente, de modo que ninguna cita quede sin responsable. No hay ninguna Lambda ni trigger descrito que ejecute esta lógica; hoy el diseño solo contempla revocar acceso (RNF-09), pero no toca las citas ya asignadas a ese profesional.

## Fricciones entre stack y requisitos

**RNF-15** exige que la URL pública del tenant "renderice contenido correctamente sin JavaScript habilitado" y sea indexable por buscadores. Angular por defecto es una SPA que depende de JavaScript en cliente; esto solo se cumple con **Angular Universal (SSR)** o prerenderizado estático, y el documento de stack no lo menciona. Vale la pena dejarlo explícito como decisión técnica, no dar por hecho que "Angular" ya lo resuelve.[^2_1]

Keycloak no es un servicio serverless: requiere un contenedor corriendo 24/7 (realm, base de datos propia), lo cual choca con el resto de la arquitectura basada en Lambda y con la restricción del SRS de que "el equipo no cuenta con presupuesto para infraestructura de producción a gran escala". Conviene precisar dónde se aloja ese contenedor (Railway/Render, mencionados como alternativas de bajo costo en el propio SRS) y su costo operativo, o evaluar si conviene documentar esa dependencia como riesgo.[^2_1]

## Puntos ya correctos que se sostienen

El uso de `active: false` para dar de baja servicios sin borrarlos físicamente cumple bien con RN-2.1 en cuanto a integridad referencial, aunque falte el snapshot mencionado arriba. La decisión de UTC estricto en `start_time`/`end_time` cumple directamente con RF-1.3. Y la casilla de Habeas Data con timestamp en `client_info` cubre razonablemente RF-3.2b y RNF-13, aunque conviene loguear también el user-agent/IP del consentimiento para reforzar la trazabilidad auditable que pide RNF-13.

<span style="display:none">[^2_2]</span>

<div align="center">⁂</div>

[^2_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf

[^2_2]: Grupo-3.-Aterrizaje-Idea-Negocio.docx.pdf


---

# Revisa ahora este: Aquí tienes el documento técnico estructurado y corregido, integrando todas las observaciones sobre transacciones atómicas, validaciones de seguridad, alineación estricta con el alcance del SRS y los ajustes al modelo de datos para cumplir con las reglas de negocio. Está listo para ser copiado y exportado a tu procesador de texto.

Documento de Arquitectura y Ruta de Implementación: ReservaYa
Este documento define la arquitectura distribuida serverless, el stack tecnológico y la ruta de desarrollo para la plataforma multi-tenant de reservas, incorporando almacenamiento optimizado en costos y el flujo integral de pagos, alineado estrictamente con los requisitos de la Fase 1 (MVP).

1. Stack Tecnológico
Frontend (Portal y Panel): Angular con Angular Universal (SSR) o prerenderizado estático. Diseño web responsive bilingüe (español/inglés) garantizando que la URL pública sea indexable por motores de búsqueda y funcional sin depender de JavaScript en el cliente, cumpliendo el RNF-15. Se prioriza web sobre aplicación nativa en esta fase.
Backend Core: Node.js desplegado en funciones AWS Lambda para garantizar escalabilidad independiente del tráfico.
Base de Datos: MongoDB Atlas. Colecciones principales con el campo obligatorio tenant_id para garantizar aislamiento de datos. Incorpora un diseño inmutable (append-only) para el registro de transacciones financieras.
Autenticación y Autorización: Keycloak. Gestión de identidades, administración de tenants y control de acceso basado en roles. (Nota técnica: Al no ser serverless y requerir un contenedor 24/7, se desplegará en plataformas PaaS de bajo costo como Railway o Render, asumiendo su costo operativo como parte de la infraestructura base).
Inteligencia Artificial y Mensajería: Integración de WhatsApp Business API con Amazon SQS como cola de mensajes, procesada asíncronamente por una Lambda independiente que utiliza Groq para interpretar intenciones de reserva.
Notificaciones de Respaldo: Resend (Email/SMS) como canal secundario ante fallos de conectividad con Meta.
Pagos y Recaudo: PayU o Wompi integrados a través de una interfaz abstracta (plug-and-play).
Almacenamiento y Respaldos: Cloudflare R2 (compatible con API S3) para almacenar copias de seguridad y logs de auditoría, eliminando los costos de transferencia de salida de AWS.
2. Flujo de Datos y Operación
A. Flujo del Sitio Web (Panel Administrativo y Portal Cliente)

El cliente accede al portal público del negocio.
Keycloak valida los roles para usuarios registrados o permite el flujo de reserva como invitado.
El frontend en Angular se comunica con la API Gateway de AWS, invocando la Lambda Core.
La Lambda valida la disponibilidad en MongoDB evitando superposiciones de horario mediante transacciones atómicas.
El cliente acepta explícitamente las políticas de Habeas Data y procede al pago del anticipo mediante PayU/Wompi.
B. Flujo del Asistente de WhatsApp

El cliente envía un mensaje al número del negocio; el Webhook de Meta lo reenvía a AWS API Gateway.
El mensaje se encola inmediatamente en Amazon SQS y se responde a Meta con un código HTTP 200.
La Lambda de IA (Groq) consume el mensaje, consulta disponibilidad y genera un enlace de pago único que envía por el chat.
Al aprobarse el pago, la pasarela notifica vía Webhook al sistema, que confirma la cita y envía el comprobante.
C. Flujo de Pagos, Comisiones y Saldo

Pagos Virtuales (Adelantados - Fase 1): Tras la aprobación de la pasarela, el backend retiene la comisión de ReservaYa sobre el anticipo calculada en base al plan del negocio y asienta el registro en el Ledger inmutable.
Diseño para Fases Futuras (Fuera del alcance del MVP): La liquidación automatizada a cuenta bancaria (RN-5.7, RN-5.8) y la gestión de suspensión por saldo negativo acumulado por pagos físicos (RN-5.9) quedan diseñadas para operar mediante Cron Jobs semanales en AWS EventBridge, pero su implementación en código se posterga para fases posteriores.
3\. Modelo Entidad-Relación y Motor Anti-Cruce (MongoDB Atlas)
Para cumplir con el aislamiento estricto de datos por tenant (RN-1.2), cada colección incluye obligatoriamente el campo tenant_id.

A. Colección tenants

\_id: ObjectId (Primary Key)
tenant_id: String (Indexed, Unique)
plan: String - Define el modelo escalonado/freemium para el cálculo de comisión, dando soporte a RN-5.1.
timezone: String
currency: String
settings: Object
B. Colección appointments (Citas y Snapshot)

\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
professional_id: ObjectId (Indexed)
client_info: Object (Nombre, teléfono/correo, IP, User-Agent y timestamp de aceptación de Habeas Data para auditoría RNF-13).
service_snapshot: Object (name, price, duration_minutes) - Captura y congela las condiciones del servicio vigentes al momento de reserva, cumpliendo RN-2.1.
start_time: ISODate (Almacenado estrictamente en UTC, cumple RF-1.3).
end_time: ISODate (UTC)
status: String (pending_payment, confirmed, completed, no_show, cancelled)
Gestión de Slots e Índices:

Índice TTL para Liberación de Pagos: Se implementa un índice de tiempo de vida (TTL) para liberar automáticamente el horario si el pago no se aprueba en 15 minutos (RNF-21). db.appointments.createIndex({ created_at: 1 }, { expireAfterSeconds: 900, partialFilterExpression: { status: 'pending_payment' } })
4\. Desarrollo de AWS Lambdas en Node.js (Correcciones de Concurrencia y Seguridad)
A. Lambda de Gestión de Catálogo (Validación estricta de Tenant) Para cumplir con el rechazo del 100% de solicitudes sin identificador válido (RNF-03), se implementa una validación explícita de seguridad al inicio del handler.

JavaScript
exports.handler = async (event) => {
// Validación de seguridad estricta RNF-03
const tenantId = event.requestContext?.authorizer?.tenant_id;
if (!tenantId) {
return { statusCode: 401, body: JSON.stringify({ error: "Unauthorized: Missing tenant_id" }) };
}

```
try {
    const db = client.db('reservaya');
    const services = await db.collection('services').find({ tenant_id: tenantId, active: true }).toArray();
    return { statusCode: 200, body: JSON.stringify(services) };
} catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
}
```

};

B. Lambda del Motor Anti-Cruce (Transacciones Atómicas) Para certificar el rechazo del 100% de reservas solapadas ante concurrencia extrema (RNF-02), se abandona el patrón findOne seguido de insertOne que genera condiciones de carrera. Se utilizan Transacciones ACID (session.withTransaction).

JavaScript
exports.handler = async (event) => {
const { tenant_id, professional_id, start_time, end_time, client_info, service_snapshot } = JSON.parse(event.body);
const session = client.startSession();

```
try {
    let newAppointmentId;
    await session.withTransaction(async () => {
        const db = client.db('reservaya');
        const overlap = await db.collection('appointments').findOne({
            tenant_id, professional_id,
            status: { $in: ['confirmed', 'pending_payment'] },
            $or: [
                { start_time: { $lt: new Date(end_time), $gte: new Date(start_time) } },
                { end_time: { $gt: new Date(start_time), $lte: new Date(end_time) } },
                { start_time: { $lte: new Date(start_time) }, end_time: { $gte: new Date(end_time) } }
            ]
        }, { session });

        if (overlap) {
            throw new Error("CONFLICT: Horario no disponible.");
        }

        const result = await db.collection('appointments').insertOne({
            tenant_id, professional_id, service_snapshot, client_info,
            start_time: new Date(start_time),
            end_time: new Date(end_time),
            status: 'pending_payment',
            created_at: new Date()
        }, { session });
        
        newAppointmentId = result.insertedId;
    });

    return { statusCode: 201, body: JSON.stringify({ appointment_id: newAppointmentId, message: "Bloqueo temporal exitoso." }) };
} catch (error) {
    const isConflict = error.message.includes("CONFLICT");
    return { statusCode: isConflict ? 409 : 500, body: JSON.stringify({ message: error.message }) };
} finally {
    await session.endSession();
}
```

};

C. Trigger de Revocación de Accesos Para satisfacer RN-2.4, se programa una Lambda suscrita a los eventos de modificación de la colección professionals. Cuando el acceso de un profesional es revocado, la función asíncrona busca automáticamente sus citas con start_time > now y las transiciona al estado cancelled (disparando notificaciones a los clientes respectivos) o las etiqueta para reasignación, evitando que existan citas sin responsable en el sistema.

Confirmado: esto valida exactamente la duda técnica que tenía. Ahora reviso la versión corregida completa.

## Buen progreso, pero queda un vacío técnico real

El documento corrigió bien tres de mis observaciones anteriores: separó explícitamente el alcance de Fase 1 frente a liquidación bancaria futura, agregó `plan` a `tenants`, y `service_snapshot` a `appointments`. Sin embargo, la "solución" de transacciones ACID para el motor anti-cruce **no elimina la condición de carrera**; solo la reduce.

Esto no es una opinión, es una propiedad documentada de MongoDB: las transacciones multi-documento usan **snapshot isolation**, que evita lecturas sucias y no repetibles, pero admite explícitamente **write skew** — dos transacciones concurrentes leen el mismo snapshot (ninguna ve overlap), y cada una inserta un documento *distinto* (no hay conflicto de escritura porque no tocan el mismo documento físico). MongoDB solo aborta una transacción con `WriteConflict` cuando dos transacciones modifican **el mismo documento**; como aquí cada solicitud inserta un `_id` nuevo, el motor de bloqueo no detecta nada en común entre ellas. En otras palabras: envolver el `findOne` + `insertOne` en `session.withTransaction` da atomicidad (todo o nada) y aislamiento de lectura, pero no impide que dos citas solapadas se confirmen si llegan dentro de la misma ventana de tiempo — justo el escenario que **RNF-02 exige cubrir al 100%** con 2 solicitudes simultáneas.[^3_1][^3_2][^3_3][^3_4][^3_5]

**La corrección real** requiere "materializar" el conflicto en un documento compartido, tal como lo describe la literatura de control de concurrencia: discretizar la agenda en franjas fijas (ej. bloques de 15 minutos según `duration_minutes`) e insertar, dentro de la misma transacción, un documento de "slot" por cada bloque ocupado, con un índice único real sobre `{tenant_id, professional_id, slot_start}`. Si un slot ya existe, MongoDB rechaza la inserción por violación de índice único —eso sí es una garantía de motor de base de datos, no de aplicación. La transacción actual queda bien como mecanismo para insertar múltiples documentos de forma atómica (uno por slot, más el documento de la cita), pero el índice único sobre los slots es lo que realmente cierra la ventana de carrera, no la transacción por sí sola.[^3_6]

## Riesgo del TTL para expirar pagos pendientes

El índice TTL sobre `created_at` con `expireAfterSeconds: 900` y `partialFilterExpression: {status: 'pending_payment'}` es una implementación limpia y correcta sintácticamente. Pero tiene un efecto secundario que vale la pena anticipar: el proceso de limpieza TTL de MongoDB corre en segundo plano cada ~60 segundos (no es instantáneo al segundo 900 exacto), y sobre todo, **borra físicamente el documento**. Si la pasarela de pago (PayU/Wompi) tarda más de 15 minutos en confirmar o el webhook llega tarde, el sistema ya no tendrá el `appointment_id` para conciliar ese pago, y ese dinero quedaría "huérfano" sin cita asociada. Es preferible que una Lambda programada (no un TTL de borrado físico) cambie el estado a `expired` en vez de eliminar el documento, conservando el registro para poder reembolsar automáticamente si el pago llega después de vencido el bloqueo — esto además alimenta el Ledger con un tipo `refund` trazable, cumpliendo mejor RNF-19.

## Trigger de revocación: aclarar el mecanismo

La sección C describe una "Lambda suscrita a eventos de modificación de `professionals`" para cumplir RN-2.4, pero no especifica qué tecnología dispara ese evento. MongoDB no tiene triggers nativos gestionados desde Lambda de AWS directamente; para lograr esto con el stack ya elegido hay dos caminos válidos: (1) usar **MongoDB Atlas Triggers** (el servicio gestionado de Atlas, no de AWS) que sí puede invocar una función al detectar cambios en `professionals`, o (2) que la propia Lambda que atiende el endpoint de "revocar acceso" ejecute la lógica de reasignación/cancelación de forma síncrona dentro de la misma transacción, sin depender de un listener aparte. Conviene que el documento diga explícitamente cuál de las dos usa, porque "Lambda suscrita a MongoDB" tal como está escrito no es una integración nativa de AWS y alguien podría intentar implementarla sin darse cuenta de que necesita Atlas Triggers como intermediario.

## Lo que ya quedó bien resuelto

RNF-03 ahora se cumple correctamente: la validación explícita de `tenantId` con retorno 401 antes de tocar la base de datos es exactamente lo que pedía el requisito. El alcance de liquidación semanal quedó bien delimitado como diseño-sin-implementación, coherente con la exclusión de Fase 1 del SRS. Y `service_snapshot` resuelve RN-2.1 tal como se planteó. Con el ajuste del modelo de slots para el anti-cruce, este diseño quedaría alineado de forma verificable con RNF-02.[^3_5]

<span style="display:none">[^3_10][^3_11][^3_12][^3_13][^3_14][^3_15][^3_16][^3_17][^3_18][^3_7][^3_8][^3_9]</span>

<div align="center">⁂</div>

[^3_1]: https://source.wiredtiger.com/mongodb-6.0/explain_isolation.html

[^3_2]: https://dblog.co.kr/en/posts/mongodb-acid-part-3

[^3_3]: https://www.dbta.com/Columns/MongoDB-Matters/Limitations-in-MongoDB-Transactions-127057.aspx

[^3_4]: https://www.mongodb.com/docs/manual/faq/concurrency/

[^3_5]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf

[^3_6]: https://www.linkedin.com/pulse/transactions-part-3-inspired-designing-dataintensive-muhammad-adam-9kngf

[^3_7]: Grupo-3.-Aterrizaje-Idea-Negocio.docx.pdf

[^3_8]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf

[^3_9]: https://stackoverflow.com/questions/78659166/mongodb-doesnt-lock-a-document-does-it

[^3_10]: https://stackoverflow.com/questions/51903295/transaction-lock-in-mongodb/51906157

[^3_11]: https://www.mongodb.com/docs/manual/core/transactions/

[^3_12]: https://stackoverflow.com/questions/52481240/how-to-run-mongodb-query-with-lock-document-for-later-update

[^3_13]: https://www.mongodb.com/community/forums/t/implementing-locking-in-transaction-for-read-and-write/127845

[^3_14]: https://stackoverflow.com/questions/12493576/multi-collection-multi-document-transactions-in-mongodb

[^3_15]: https://www.mongodb.com/community/forums/t/does-a-transaction-lock-a-document-from-being-found-or-from-being-written-to/320170

[^3_16]: https://www.mongodb.com/docs/languages/python/pymongo-driver/current/crud/transactions/

[^3_17]: https://github.com/marco-luzzara/mongodb-transaction-simulation/blob/main/doc/README.md

[^3_18]: https://dev.to/sanya_davtyan/transactions-in-mongodb-2iaa


---

# Corrige y dame en párrafos cortos lo que hay que corregir:

Aquí tienes el documento técnico estructurado y corregido, integrando todas las observaciones sobre transacciones atómicas, validaciones de seguridad, alineación estricta con el alcance del SRS y los ajustes al modelo de datos para cumplir con las reglas de negocio. Está listo para ser copiado y exportado a tu procesador de texto.

Documento de Arquitectura y Ruta de Implementación: ReservaYa
Este documento define la arquitectura distribuida serverless, el stack tecnológico y la ruta de desarrollo para la plataforma multi-tenant de reservas, incorporando almacenamiento optimizado en costos y el flujo integral de pagos, alineado estrictamente con los requisitos de la Fase 1 (MVP).

1. Stack Tecnológico
Frontend (Portal y Panel): Angular con Angular Universal (SSR) o prerenderizado estático. Diseño web responsive bilingüe (español/inglés) garantizando que la URL pública sea indexable por motores de búsqueda y funcional sin depender de JavaScript en el cliente, cumpliendo el RNF-15. Se prioriza web sobre aplicación nativa en esta fase.
Backend Core: Node.js desplegado en funciones AWS Lambda para garantizar escalabilidad independiente del tráfico.
Base de Datos: MongoDB Atlas. Colecciones principales con el campo obligatorio tenant_id para garantizar aislamiento de datos. Incorpora un diseño inmutable (append-only) para el registro de transacciones financieras.
Autenticación y Autorización: Keycloak. Gestión de identidades, administración de tenants y control de acceso basado en roles. (Nota técnica: Al no ser serverless y requerir un contenedor 24/7, se desplegará en plataformas PaaS de bajo costo como Railway o Render, asumiendo su costo operativo como parte de la infraestructura base).
Inteligencia Artificial y Mensajería: Integración de WhatsApp Business API con Amazon SQS como cola de mensajes, procesada asíncronamente por una Lambda independiente que utiliza Groq para interpretar intenciones de reserva.
Notificaciones de Respaldo: Resend (Email/SMS) como canal secundario ante fallos de conectividad con Meta.
Pagos y Recaudo: PayU o Wompi integrados a través de una interfaz abstracta (plug-and-play).
Almacenamiento y Respaldos: Cloudflare R2 (compatible con API S3) para almacenar copias de seguridad y logs de auditoría, eliminando los costos de transferencia de salida de AWS.
2. Flujo de Datos y Operación
A. Flujo del Sitio Web (Panel Administrativo y Portal Cliente)

El cliente accede al portal público del negocio.
Keycloak valida los roles para usuarios registrados o permite el flujo de reserva como invitado.
El frontend en Angular se comunica con la API Gateway de AWS, invocando la Lambda Core.
La Lambda valida la disponibilidad en MongoDB evitando superposiciones de horario mediante transacciones atómicas.
El cliente acepta explícitamente las políticas de Habeas Data y procede al pago del anticipo mediante PayU/Wompi.
B. Flujo del Asistente de WhatsApp

El cliente envía un mensaje al número del negocio; el Webhook de Meta lo reenvía a AWS API Gateway.
El mensaje se encola inmediatamente en Amazon SQS y se responde a Meta con un código HTTP 200.
La Lambda de IA (Groq) consume el mensaje, consulta disponibilidad y genera un enlace de pago único que envía por el chat.
Al aprobarse el pago, la pasarela notifica vía Webhook al sistema, que confirma la cita y envía el comprobante.
C. Flujo de Pagos, Comisiones y Saldo

Pagos Virtuales (Adelantados - Fase 1): Tras la aprobación de la pasarela, el backend retiene la comisión de ReservaYa sobre el anticipo calculada en base al plan del negocio y asienta el registro en el Ledger inmutable.
Diseño para Fases Futuras (Fuera del alcance del MVP): La liquidación automatizada a cuenta bancaria (RN-5.7, RN-5.8) y la gestión de suspensión por saldo negativo acumulado por pagos físicos (RN-5.9) quedan diseñadas para operar mediante Cron Jobs semanales en AWS EventBridge, pero su implementación en código se posterga para fases posteriores.
3\. Modelo Entidad-Relación y Motor Anti-Cruce (MongoDB Atlas)
Para cumplir con el aislamiento estricto de datos por tenant (RN-1.2), cada colección incluye obligatoriamente el campo tenant_id.

A. Colección tenants

\_id: ObjectId (Primary Key)
tenant_id: String (Indexed, Unique)
plan: String - Define el modelo escalonado/freemium para el cálculo de comisión, dando soporte a RN-5.1.
timezone: String
currency: String
settings: Object
B. Colección appointments (Citas y Snapshot)

\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
professional_id: ObjectId (Indexed)
client_info: Object (Nombre, teléfono/correo, IP, User-Agent y timestamp de aceptación de Habeas Data para auditoría RNF-13).
service_snapshot: Object (name, price, duration_minutes) - Captura y congela las condiciones del servicio vigentes al momento de reserva, cumpliendo RN-2.1.
start_time: ISODate (Almacenado estrictamente en UTC, cumple RF-1.3).
end_time: ISODate (UTC)
status: String (pending_payment, confirmed, completed, no_show, cancelled)
Gestión de Slots e Índices:

Índice TTL para Liberación de Pagos: Se implementa un índice de tiempo de vida (TTL) para liberar automáticamente el horario si el pago no se aprueba en 15 minutos (RNF-21). db.appointments.createIndex({ created_at: 1 }, { expireAfterSeconds: 900, partialFilterExpression: { status: 'pending_payment' } })
4\. Desarrollo de AWS Lambdas en Node.js (Correcciones de Concurrencia y Seguridad)
A. Lambda de Gestión de Catálogo (Validación estricta de Tenant) Para cumplir con el rechazo del 100% de solicitudes sin identificador válido (RNF-03), se implementa una validación explícita de seguridad al inicio del handler.

JavaScript
exports.handler = async (event) => {
// Validación de seguridad estricta RNF-03
const tenantId = event.requestContext?.authorizer?.tenant_id;
if (!tenantId) {
return { statusCode: 401, body: JSON.stringify({ error: "Unauthorized: Missing tenant_id" }) };
}

```
try {
    const db = client.db('reservaya');
    const services = await db.collection('services').find({ tenant_id: tenantId, active: true }).toArray();
    return { statusCode: 200, body: JSON.stringify(services) };
} catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
}
```

};

B. Lambda del Motor Anti-Cruce (Transacciones Atómicas) Para certificar el rechazo del 100% de reservas solapadas ante concurrencia extrema (RNF-02), se abandona el patrón findOne seguido de insertOne que genera condiciones de carrera. Se utilizan Transacciones ACID (session.withTransaction).

JavaScript
exports.handler = async (event) => {
const { tenant_id, professional_id, start_time, end_time, client_info, service_snapshot } = JSON.parse(event.body);
const session = client.startSession();

```
try {
    let newAppointmentId;
    await session.withTransaction(async () => {
        const db = client.db('reservaya');
        const overlap = await db.collection('appointments').findOne({
            tenant_id, professional_id,
            status: { $in: ['confirmed', 'pending_payment'] },
            $or: [
                { start_time: { $lt: new Date(end_time), $gte: new Date(start_time) } },
                { end_time: { $gt: new Date(start_time), $lte: new Date(end_time) } },
                { start_time: { $lte: new Date(start_time) }, end_time: { $gte: new Date(end_time) } }
            ]
        }, { session });

        if (overlap) {
            throw new Error("CONFLICT: Horario no disponible.");
        }

        const result = await db.collection('appointments').insertOne({
            tenant_id, professional_id, service_snapshot, client_info,
            start_time: new Date(start_time),
            end_time: new Date(end_time),
            status: 'pending_payment',
            created_at: new Date()
        }, { session });
        
        newAppointmentId = result.insertedId;
    });

    return { statusCode: 201, body: JSON.stringify({ appointment_id: newAppointmentId, message: "Bloqueo temporal exitoso." }) };
} catch (error) {
    const isConflict = error.message.includes("CONFLICT");
    return { statusCode: isConflict ? 409 : 500, body: JSON.stringify({ message: error.message }) };
} finally {
    await session.endSession();
}
```

};

C. Trigger de Revocación de Accesos Para satisfacer RN-2.4, se programa una Lambda suscrita a los eventos de modificación de la colección professionals. Cuando el acceso de un profesional es revocado, la función asíncrona busca automáticamente sus citas con start_time > now y las transiciona al estado cancelled (disparando notificaciones a los clientes respectivos) o las etiqueta para reasignación, evitando que existan citas sin responsable en el sistema.

This documento es idéntico al que ya revisé en el turno anterior (mismo texto, mismo código). Ya identifiqué las correcciones pendientes con base en el SRS; te las dejo resumidas en párrafos cortos, sin repetir lo que ya quedó bien resuelto.[^4_1]

## Anti-cruce: la transacción no cierra la ventana de carrera

El cambio a `session.withTransaction` da atomicidad, pero las transacciones de MongoDB usan snapshot isolation, que explícitamente permite **write skew**: dos transacciones concurrentes leen el mismo snapshot (ninguna ve solapamiento) y cada una inserta un documento distinto con `_id` propio, así que el motor no detecta conflicto entre ellas. MongoDB solo aborta por `WriteConflict` cuando dos transacciones tocan el **mismo documento**; aquí cada solicitud crea uno nuevo, por lo que el problema persiste bajo la carga simultánea que exige RNF-02 (rechazo 100% con 2 solicitudes a la vez).[^4_2][^4_3][^4_1]

**Corrección necesaria**: discretizar la agenda en franjas fijas (bloques de igual duración) e insertar, dentro de la misma transacción, un documento de "slot" por cada bloque ocupado con un índice único real sobre `{tenant_id, professional_id, slot_start}`. Ahí sí hay un documento compartido sobre el cual MongoDB puede rechazar la segunda inserción por violación de índice único, que es la única garantía verificable a nivel de motor de base de datos.

## TTL de 15 minutos: riesgo de pago huérfano

El índice TTL con `expireAfterSeconds: 900` está bien construido sintácticamente, pero **borra físicamente** el documento. Si el webhook de PayU/Wompi confirma el pago después de esos 15 minutos, el sistema ya no tendrá el `appointment_id` para conciliarlo, y ese dinero quedaría sin cita asociada ni registro en el Ledger. Mejor: reemplazar el borrado TTL por una Lambda programada que cambie el estado a `expired` (sin eliminar el documento), permitiendo reembolso automático y trazabilidad si el pago llega tarde.

## Trigger de revocación: falta especificar el mecanismo real

La sección 4C habla de una "Lambda suscrita a eventos de modificación de `professionals`", pero AWS Lambda no tiene forma nativa de escuchar cambios en MongoDB Atlas. Hace falta indicar explícitamente cuál mecanismo se usa: o bien **MongoDB Atlas Triggers** (el servicio gestionado propio de Atlas que sí puede invocar una función ante un cambio), o que la misma Lambda que procesa la revocación ejecute la reasignación/cancelación de forma síncrona en la misma transacción. Dejarlo ambiguo puede llevar a implementar algo que no existe como integración nativa de AWS.

## Lo que ya quedó correctamente resuelto

RNF-03 se cumple con la validación explícita de `tenantId` y retorno 401. El alcance de liquidación semanal está bien delimitado como diseño-sin-implementación, coherente con la exclusión de Fase 1 en el SRS. `service_snapshot` resuelve RN-2.1. Con el ajuste del modelo de slots para el anti-cruce y el cambio de TTL por expiración lógica, el diseño quedaría alineado de forma verificable con RNF-02 y RNF-21.

<span style="display:none">[^4_4][^4_5]</span>

<div align="center">⁂</div>

[^4_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf

[^4_2]: https://source.wiredtiger.com/mongodb-6.0/explain_isolation.html

[^4_3]: https://dblog.co.kr/en/posts/mongodb-acid-part-3

[^4_4]: Grupo-3.-Aterrizaje-Idea-Negocio.docx.pdf

[^4_5]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf


---

# Revisa la nueva implementación, refuta y dime que puede mejorar: Aquí tienes el documento técnico con la arquitectura corregida, implementando la discretización de horarios mediante slots (bloques fijos) para garantizar el rechazo de solapamientos a nivel de base de datos, la expiración lógica programada para los pagos, y la ejecución síncrona en la revocación de accesos.

Documento de Arquitectura y Diseño Técnico: ReservaYa
Este documento define la arquitectura distribuida serverless, el stack tecnológico y la ruta de desarrollo para la plataforma multi-tenant de reservas, incorporando validaciones atómicas de concurrencia, almacenamiento optimizado en costos y el flujo integral de pagos, alineado estrictamente con los requisitos de la Fase 1 (MVP).

1. Stack Tecnológico
Frontend (Portal y Panel): Angular con Angular Universal (SSR) o prerenderizado estático. Diseño web responsive bilingüe (español/inglés) garantizando que la URL pública sea indexable por motores de búsqueda y funcional sin depender de JavaScript en el cliente (RNF-15). Se prioriza web sobre aplicación nativa en esta fase.
Backend Core: Node.js desplegado en funciones AWS Lambda para garantizar escalabilidad independiente del tráfico.
Base de Datos: MongoDB Atlas. Colecciones principales con el campo obligatorio tenant_id para garantizar aislamiento de datos (RN-1.2). Incorpora un modelo de datos discretizado (slots) para garantizar control de concurrencia y un diseño inmutable (append-only) para el registro de transacciones financieras.
Autenticación y Autorización: Keycloak. Gestión de identidades, administración de tenants y control de acceso basado en roles. (Nota técnica: Al no ser serverless y requerir un contenedor 24/7, se desplegará en plataformas PaaS de bajo costo como Railway o Render, asumiendo su costo operativo como parte de la infraestructura base).
Inteligencia Artificial y Mensajería: Integración de WhatsApp Business API con Amazon SQS como cola de mensajes, procesada asíncronamente por una Lambda independiente que utiliza Groq para interpretar intenciones de reserva.
Notificaciones de Respaldo: Resend (Email/SMS) como canal secundario ante fallos de conectividad con Meta.
Pagos y Recaudo: PayU o Wompi integrados a través de una interfaz abstracta (plug-and-play).
Almacenamiento y Respaldos: Cloudflare R2 (compatible con API S3) para almacenar copias de seguridad y logs de auditoría, eliminando los costos de transferencia de salida de AWS.
2. Flujo de Datos y Operación
A. Flujo del Sitio Web (Panel Administrativo y Portal Cliente)

El cliente accede al portal público del negocio.
Keycloak valida los roles para usuarios registrados o permite el flujo de reserva como invitado.
El frontend en Angular se comunica con la API Gateway de AWS, invocando la Lambda Core.
La Lambda inserta los bloques de tiempo (slots) en MongoDB, apoyándose en un índice único compuesto para delegar al motor de base de datos el rechazo estricto ante solapamientos.
El cliente acepta explícitamente las políticas de Habeas Data y procede al pago del anticipo mediante PayU/Wompi.
B. Flujo de Pagos, Comisiones y Saldo

Pagos Virtuales (Adelantados - Fase 1): Tras la aprobación de la pasarela, el backend retiene la comisión de ReservaYa sobre el anticipo, calculada en base al plan del negocio, y asienta el registro en el Ledger inmutable.
Diseño para Fases Futuras (Fuera del alcance del MVP): La liquidación automatizada a cuenta bancaria (RN-5.7, RN-5.8) y la gestión de suspensión por saldo negativo acumulado por pagos físicos (RN-5.9) quedan diseñadas para operar mediante Cron Jobs semanales en AWS EventBridge, pero su implementación en código se posterga para fases posteriores.
3\. Modelo Entidad-Relación y Motor Anti-Cruce (MongoDB Atlas)
A. Colección tenants

\_id: ObjectId (Primary Key)
tenant_id: String (Indexed, Unique)
plan: String - Define el modelo escalonado/freemium para el cálculo de comisión, dando soporte a RN-5.1.
timezone: String
currency: String
B. Colección appointments (Citas y Snapshot)

\_id: ObjectId (Primary Key)
tenant_id: String (Indexed)
professional_id: ObjectId (Indexed)
client_info: Object (Nombre, teléfono/correo, IP, User-Agent y timestamp de aceptación de Habeas Data para auditoría estricta de RNF-13).
service_snapshot: Object (name, price, duration_minutes) - Captura y congela las condiciones del servicio vigentes al momento de reserva (RN-2.1).
start_time: ISODate (Almacenado estrictamente en UTC, cumple RF-1.3).
duration_minutes: Number
status: String (pending_payment, confirmed, completed, no_show, cancelled, expired)
C. Colección time_slots (Rechazo Estricto de Concurrencia)
Para cerrar la ventana de write skew permitida por el snapshot isolation, la agenda se discretiza en franjas fijas (por ejemplo, bloques de 15 minutos).

\_id: ObjectId (Primary Key)
tenant_id: String
professional_id: ObjectId
slot_start: ISODate (UTC)
appointment_id: ObjectId
Índice Único Real: db.time_slots.createIndex({ tenant_id: 1, professional_id: 1, slot_start: 1 }, { unique: true }). Esta es la barrera criptográfica del motor: cualquier inserción simultánea en el mismo bloque generará un error E11000 comprobable, satisfaciendo el RNF-02 ante concurrencia extrema.
4\. Desarrollo de AWS Lambdas en Node.js (Reglas Críticas)
A. Lambda de Gestión de Catálogo (Validación estricta de Tenant) Implementa una validación temprana del token para rechazar operaciones sin identificador válido (RNF-03).

JavaScript
exports.handler = async (event) => {
const tenantId = event.requestContext?.authorizer?.tenant_id;
if (!tenantId) {
return { statusCode: 401, body: JSON.stringify({ error: "Unauthorized: Missing tenant_id" }) };
}

```
try {
    const db = client.db('reservaya');
    const services = await db.collection('services').find({ tenant_id: tenantId, active: true }).toArray();
    return { statusCode: 200, body: JSON.stringify(services) };
} catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
}
```

};

B. Lambda del Motor Anti-Cruce (Inserción Discreta y Atómica)
Combina transacciones ACID con la discretización de slots. Si dos solicitudes ingresan exactamente al mismo tiempo y logran leer un snapshot limpio, al intentar insertar los bloques en time_slots, MongoDB lanzará un DuplicateKey sobre la transacción que llegue un milisegundo más tarde.

JavaScript
exports.handler = async (event) => {
const { tenant_id, professional_id, start_time, duration_minutes, client_info, service_snapshot } = JSON.parse(event.body);
const session = client.startSession();

```
try {
    let newApptId;
    await session.withTransaction(async () => {
        const db = client.db('reservaya');
        
        // 1. Crear documento de cita general
        const result = await db.collection('appointments').insertOne({
            tenant_id, professional_id, service_snapshot, client_info,
            start_time: new Date(start_time), duration_minutes,
            status: 'pending_payment', created_at: new Date()
        }, { session });
        
        newApptId = result.insertedId;
        
        // 2. Discretizar duración en slots (ej. 15 minutos cada uno) y forzar índice único
        const slots = [];
        let currentSlot = new Date(start_time).getTime();
        const endSlot = currentSlot + (duration_minutes * 60000);
        
        while (currentSlot < endSlot) {
            slots.push({
                tenant_id, professional_id, 
                slot_start: new Date(currentSlot), 
                appointment_id: newApptId
            });
            currentSlot += 15 * 60000;
        }
        
        // Lanza Error 11000 (DuplicateKey) garantizado por el motor si hay cruce
        await db.collection('time_slots').insertMany(slots, { session });
    });

    return { statusCode: 201, body: JSON.stringify({ appointment_id: newApptId }) };
} catch (error) {
    // Validación para rechazar el 100% de solapamientos (RNF-02)
    const isConflict = error.code === 11000; 
    return { statusCode: isConflict ? 409 : 500, body: JSON.stringify({ message: isConflict ? "Horario no disponible." : error.message }) };
} finally {
    await session.endSession();
}
```

};

C. Expiración Lógica de Pagos (Evitando Huérfanos) Para dar cumplimiento a la liberación de horarios en 15 minutos (RNF-21) sin destruir el registro físico de la cita en caso de que el webhook de Wompi/PayU ingrese tarde, se utiliza un evento programado en Amazon EventBridge que activa una Lambda cada minuto.

Acción: La Lambda ejecuta un updateMany que cambia el status a expired para todas las citas en pending_paymentcuyo created_at sea mayor a 15 minutos, y adicionalmente elimina los documentos correspondientes en time_slotspara liberar los bloques en la agenda.
D. Lógica Síncrona de Revocación de Accesos Para garantizar que ninguna cita quede huérfana cuando el dueño revoca a un profesional (RN-2.4), la misma Lambda encargada de retirar los accesos (RevokeProfessionalAccess) ejecuta de forma síncrona y dentro de la misma transacción de MongoDB la siguiente lógica: actualiza todas las citas donde professional_id coincide y start_time > now(), etiquetándolas como needs_reassignment. Esto fuerza al negocio a reasignar las citas desde el panel administrativo, centralizando la lógica de negocio sin depender de triggers o eventos asíncronos frágiles.

Buen avance: el modelo de `time_slots` con índice único sí resuelve, esta vez de verdad, el problema de fondo que señalé antes. Pero hay un vacío de validación que anula esa garantía en un caso concreto, y una regresión en el esquema de `tenants`. Van los puntos en párrafos cortos.

## Lo que ahora sí funciona

El rediseño con `time_slots` es la corrección correcta: al insertar documentos discretos por bloque dentro de la misma transacción que crea la cita, dos solicitudes concurrentes sí competirán por **el mismo documento físico** (misma clave `{tenant_id, professional_id, slot_start}`), y ahí el motor WiredTiger genuinamente aborta una con `WriteConflict` o `E11000`. Esto es distinto del intento anterior: ya no depende de que ninguna transacción "vea" a la otra, sino de una restricción de unicidad real sobre datos compartidos. Con esto, RNF-02 sí es demostrable ante concurrencia extrema, no solo teóricamente.

## El hueco que rompe la garantía: falta validar el grid de horarios

El código genera `slot_start` a partir del `start_time` crudo que llega en el request, sin forzar que sea múltiplo de los 15 minutos del grid. Si dos reservas llegan con horas no alineadas —por ejemplo 10:07 (duración 15 min) y 10:15 (duración 15 min)— sus bloques de 15 min se calculan en `10:07` y `10:15` respectivamente: son claves distintas en el índice único, así que **no chocan**, aunque en el mundo real esas dos citas sí se traslapan entre 10:15 y 10:22. La discretización solo protege si todos los orígenes de reserva (portal web, WhatsApp/Groq, panel del dueño) están forzados a ofrecer y aceptar únicamente horas alineadas al grid. Hace falta una validación explícita en el backend —no solo en el frontend— que rechace o redondee cualquier `start_time` que no caiga exactamente en el grid de 15 minutos antes de generar los slots; de lo contrario, la "barrera" del índice único queda con un punto ciego real.

## Regresión: desapareció `settings` de `tenants`

En esta versión, la colección `tenants` solo tiene `tenant_id`, `plan`, `timezone` y `currency`; el campo `settings` (tolerancia de cancelación, porcentaje de anticipo, canales de notificación preferidos) que existía en iteraciones anteriores ya no aparece. Ese campo es necesario para al menos tres reglas del SRS: RN-3.3 (plazo de cancelación configurado por el negocio), RN-5.2 (porcentaje de anticipo) y RF-4.2 (canal de notificación preferido). Conviene confirmar si fue un descuido de edición o una decisión intencional; si es lo segundo, hay que decir dónde vive ahora esa configuración.[^5_1]

## Granularidad fija de 15 min puede desperdiciar tiempo de agenda

El bucle de generación de slots avanza en incrementos fijos de 15 minutos sin verificar que `duration_minutes` sea múltiplo de esa cifra. Un servicio de 20 minutos terminaría bloqueando 30 minutos reales (dos bloques de 15), dejando 10 minutos muertos que el negocio no puede vender. Conviene definir la granularidad del grid como el máximo común divisor de las duraciones típicas del catálogo del tenant (o dejarla configurable por negocio), y documentar la recomendación de que los dueños definan duraciones de servicio múltiplos de esa unidad.

## Expiración: falta atomicidad entre `appointments` y `time_slots`

La Lambda de expiración hace un `updateMany` (marca `expired`) y luego un borrado en `time_slots` como dos operaciones separadas, sin transacción. Si el proceso falla entre ambas (timeout, error de red, throttling de Lambda), puede quedar una cita marcada `expired` con sus slots todavía ocupados —bloqueando el horario indefinidamente— o, peor, los slots liberados mientras la cita sigue en `pending_payment`, lo que abriría otra vez la puerta a una doble reserva si llega el pago tarde justo cuando otro cliente ya tomó ese bloque. Ambas operaciones deben ir en una sola `session.withTransaction`, igual que en la Lambda de reservas.

## Revocación de accesos: la "misma transacción" no puede incluir a Keycloak

El punto 4D dice que la lógica se ejecuta "dentro de la misma transacción de MongoDB", pero revocar el acceso de un profesional también implica una llamada a Keycloak (sistema externo), que no puede participar de una transacción ACID de MongoDB. Si la llamada a Keycloak tiene éxito pero la transacción de Mongo falla (o al revés), queda un estado inconsistente: acceso revocado sin citas reasignadas, o citas marcadas sin que el acceso se haya revocado realmente. Conviene documentar el orden de operaciones y un mecanismo de reconciliación (reintento idempotente) para ese caso, en vez de asumir atomicidad entre dos sistemas distintos.

## Detalles menores

Llamar al índice único "barrera criptográfica" es una imprecisión terminológica: un índice único es una restricción de integridad de datos, no un mecanismo criptográfico; conviene ajustar el lenguaje para el documento final. También hay duplicación de `duration_minutes` entre el nivel raíz del documento `appointments` y dentro de `service_snapshot.duration_minutes`; conviene declarar cuál es la fuente de verdad para evitar que ambas queden desincronizadas si el flujo de creación no las asigna desde el mismo valor.

<div align="center">⁂</div>

[^5_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf


---

# ¿Que opinas?

Documento de Arquitectura y Diseño Técnico: ReservaYa

Este documento define la arquitectura distribuida serverless, el stack tecnológico y la ruta de desarrollo para la plataforma multi-tenant de reservas, incorporando validaciones atómicas de concurrencia alineadas al grid de horarios, almacenamiento optimizado en costos y el flujo integral de pagos (MVP).

1. Stack Tecnológico
Frontend (Portal y Panel): Angular con Angular Universal (SSR) o prerenderizado estático. Diseño web responsive bilingüe (español/inglés) garantizando que la URL pública sea indexable por motores de búsqueda y funcional sin depender de JavaScript en el cliente (RNF-15). Se prioriza web sobre aplicación nativa en esta fase.
Backend Core: Node.js desplegado en funciones AWS Lambda para escalabilidad independiente del tráfico.
Base de Datos: MongoDB Atlas. Colecciones con el campo obligatorio tenant_id para garantizar aislamiento de datos (RN-1.2). Incorpora un modelo discretizado (slots) para control de concurrencia y diseño inmutable (append-only) para el Ledger financiero.
Autenticación y Autorización: Keycloak. (Nota técnica: Al no ser serverless y requerir un contenedor 24/7, se desplegará en plataformas PaaS de bajo costo como Railway o Render, asumiendo su costo operativo como parte de la infraestructura base).
Inteligencia Artificial y Mensajería: Integración de WhatsApp Business API con Amazon SQS como cola de mensajes y Groq para procesamiento de intenciones.
Notificaciones de Respaldo: Resend (Email/SMS) como canal secundario.
Pagos y Recaudo: PayU o Wompi integrados a través de interfaz abstracta.
Almacenamiento y Respaldos: Cloudflare R2 (compatible con API S3) para copias de seguridad, eliminando costos de transferencia de salida de AWS.
2. Flujo de Datos y Operación
A. Flujo del Sitio Web (Panel Administrativo y Portal Cliente)

El cliente accede al portal público del negocio.
Keycloak valida los roles o permite el flujo como invitado.
El frontend invoca la Lambda Core a través de API Gateway.
La Lambda valida la alineación del horario, calcula los bloques y los inserta en MongoDB apoyándose en un índice único compuesto para delegar al motor el rechazo estricto ante solapamientos.
El cliente acepta las políticas de Habeas Data y procede al pago del anticipo.
B. Flujo de Pagos, Comisiones y Saldo

Pagos Virtuales (Fase 1): Tras la aprobación de la pasarela, el backend retiene la comisión sobre el anticipo y asienta el registro en el Ledger inmutable.
Diseño para Fases Futuras: La liquidación automatizada (RN-5.7, RN-5.8) y la gestión de suspensión por saldo negativo (RN-5.9) quedan diseñadas para operar mediante Cron Jobs semanales en AWS EventBridge, implementables en fases posteriores.
3\. Modelo Entidad-Relación y Motor Anti-Cruce (MongoDB Atlas)
A. Colección tenants

\_id: ObjectId
tenant_id: String (Indexed, Unique)
plan: String - Define el modelo escalonado/freemium (RN-5.1).
settings: Object - Contiene configuraciones críticas: slot_granularity_minutes (granularidad dinámica de agenda), cancellation_tolerance_hours (RN-3.3), advance_payment_percentage (RN-5.2) y preferred_notification_channel(RF-4.2).
timezone: String
currency: String
B. Colección appointments

\_id: ObjectId
tenant_id: String (Indexed)
professional_id: ObjectId (Indexed)
client_info: Object (Nombre, teléfono/correo, IP, User-Agent y timestamp de Habeas Data para auditoría RNF-13).
service_snapshot: Object (name, price, duration_minutes) - Fuente de verdad de las condiciones vigentes al agendar (RN-2.1).
start_time: ISODate (Almacenado en UTC, cumple RF-1.3).
status: String (pending_payment, confirmed, completed, no_show, cancelled, expired)
C. Colección time_slots (Rechazo Estricto de Concurrencia)

\_id: ObjectId
tenant_id: String
professional_id: ObjectId
slot_start: ISODate (UTC)
appointment_id: ObjectId
Índice Único Real: db.time_slots.createIndex({ tenant_id: 1, professional_id: 1, slot_start: 1 }, { unique: true }). Esta es la restricción de integridad de datos del motor: cualquier inserción simultánea en el mismo bloque generará un error E11000 comprobable, satisfaciendo RNF-02 ante concurrencia extrema.
4\. Desarrollo de AWS Lambdas en Node.js (Reglas Críticas)
A. Lambda de Gestión de Catálogo (Validación estricta de Tenant) Implementa validación temprana del token (RNF-03).

JavaScript
exports.handler = async (event) => {
const tenantId = event.requestContext?.authorizer?.tenant_id;
if (!tenantId) return { statusCode: 401, body: JSON.stringify({ error: "Unauthorized" }) };

```
try {
    const db = client.db('reservaya');
    const services = await db.collection('services').find({ tenant_id: tenantId, active: true }).toArray();
    return { statusCode: 200, body: JSON.stringify(services) };
} catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
}
```

};

B. Lambda del Motor Anti-Cruce (Validación de Grid e Inserción)
Fuerza la alineación al grid paramétrico del negocio y ejecuta la inserción atómica.

JavaScript
exports.handler = async (event) => {
const { tenant_id, professional_id, start_time, client_info, service_snapshot, slot_granularity_minutes } = JSON.parse(event.body);
const session = client.startSession();

```
try {
    const startTimeMs = new Date(start_time).getTime();
    const slotGranularityMs = slot_granularity_minutes * 60000;
    
    // Validación para evitar el punto ciego del índice único
    if (startTimeMs % slotGranularityMs !== 0) {
        return { statusCode: 400, body: JSON.stringify({ error: "El horario no está alineado a la granularidad de la agenda." }) };
    }

    let newApptId;
    await session.withTransaction(async () => {
        const db = client.db('reservaya');
        const duration = service_snapshot.duration_minutes;
        
        const result = await db.collection('appointments').insertOne({
            tenant_id, professional_id, service_snapshot, client_info,
            start_time: new Date(start_time),
            status: 'pending_payment', created_at: new Date()
        }, { session });
        
        newApptId = result.insertedId;
        
        const slots = [];
        let currentSlot = startTimeMs;
        const endSlot = startTimeMs + (duration * 60000);
        
        while (currentSlot < endSlot) {
            slots.push({
                tenant_id, professional_id, 
                slot_start: new Date(currentSlot), 
                appointment_id: newApptId
            });
            currentSlot += slotGranularityMs;
        }
        
        await db.collection('time_slots').insertMany(slots, { session });
    });

    return { statusCode: 201, body: JSON.stringify({ appointment_id: newApptId }) };
} catch (error) {
    const isConflict = error.code === 11000; 
    return { statusCode: isConflict ? 409 : 500, body: JSON.stringify({ message: isConflict ? "Horario no disponible." : error.message }) };
} finally {
    await session.endSession();
}
```

};

C. Expiración Lógica de Pagos y Liberación de Slots Un evento programado en AWS EventBridge activa una Lambda cada minuto para liberar reservas no pagadas (RNF-21). Para evitar la inconsistencia de citas expiradas con slots bloqueados (o viceversa), la Lambda procesa los vencimientos ejecutando el cambio de estado (status: expired en appointments) y la eliminación de los registros correspondientes en time_slots estrictamente dentro de una única transacción ACID (session.withTransaction).

D. Lógica Síncrona de Revocación de Accesos (Reconciliación) Dado que Keycloak (sistema externo) no puede participar en una transacción ACID de MongoDB, se emplea un patrón de orquestación con reintentos para cumplir RN-2.4:

Se ejecuta la transacción en MongoDB revocando la bandera de acceso interno y etiquetando simultáneamente las citas futuras del profesional como needs_reassignment.
Posteriormente, se invoca a Keycloak. Si Keycloak falla, la inconsistencia queda aislada en la sesión externa, permitiendo ejecutar un reintento (idempotencia) sin que las citas corran el riesgo de quedar huérfanas en la base de datos.

Este es el mejor de los cuatro documentos que has traído: resuelve directamente los tres puntos pendientes de la ronda anterior (alineación al grid, `settings` restaurado, atomicidad en la expiración). Queda sólido en general, pero encontré una falla de diseño que reabre parcialmente el mismo problema que ya habían cerrado, y dos detalles de implementación menores.

## El problema real: la granularidad no debe venir del cliente

La validación de alineación al grid (`startTimeMs % slotGranularityMs !== 0`) es correcta matemáticamente, pero `slot_granularity_minutes` se recibe directamente del `body` de la solicitud, no se consulta desde `tenants.settings` en la base de datos. Esto reabre exactamente la vulnerabilidad que se acababa de cerrar: si dos clientes distintos (por ejemplo, el portal web y el bot de WhatsApp, o un cliente malicioso) envían valores de granularidad diferentes para el mismo tenant, cada uno calculará `slot_start` con un grid distinto, y dos citas que se traslapan en la realidad pueden terminar generando claves de `time_slots` no coincidentes, evadiendo el índice único. La granularidad debe leerse siempre desde `db.collection('tenants').findOne({tenant_id}).settings.slot_granularity_minutes` dentro de la Lambda, nunca confiar en el valor que manda el llamador, precisamente porque es un parámetro que define la integridad del anti-cruce.

Relacionado con esto: si un negocio cambia su `slot_granularity_minutes` después de tener citas futuras ya agendadas con la granularidad anterior, los `time_slots` viejos quedan calculados con un grid distinto al nuevo, y una reserva nueva podría no detectar el conflicto contra una cita antigua. Conviene bloquear ese campo para edición una vez el tenant tiene reservas activas, o correr una migración de recomputación de `time_slots` al cambiarlo.

## Bug menor: fuga de sesión en el camino de validación

El código llama a `client.startSession()` antes de validar la alineación del grid, y si la validación falla, hace `return` sin ejecutar `session.endSession()` (ese bloque `finally` solo cubre el flujo dentro del `try`). Cada solicitud rechazada por desalineación deja una sesión lógica abierta en el driver hasta que expire por timeout. La corrección simple es mover la validación de alineación **antes** de crear la sesión, ya que no depende de ninguna operación de base de datos.

## Ventana de seguridad en la revocación con Keycloak

El patrón de orquestación (Mongo primero, Keycloak después, con reintento) es razonable dado que no existe una transacción distribuida real entre ambos sistemas. Pero mientras el reintento a Keycloak no se complete, el profesional revocado internamente aún podría autenticarse con un token válido de Keycloak si algún endpoint solo valida el token sin cruzar el estado interno. Vale la pena dejar explícito en el documento que **todo** endpoint protegido debe verificar también el flag `active` del profesional en MongoDB en cada solicitud (no solo confiar en la validez del token), como defensa adicional mientras se sincroniza la revocación externa. También conviene precisar el mecanismo de reintento (cola con backoff, función programada de reconciliación, etc.), porque "permitiendo ejecutar un reintento" tal como está escrito es una intención, no un mecanismo verificable.

## Lo que ya quedó bien resuelto

`settings` con `slot_granularity_minutes`, `cancellation_tolerance_hours`, `advance_payment_percentage` y `preferred_notification_channel` cubre correctamente RN-3.3, RN-5.2 y RF-4.2. La expiración transaccional (cambiar a `expired` y borrar `time_slots` en la misma transacción) cierra el riesgo de inconsistencia que señalé antes. Y usar `service_snapshot.duration_minutes` como única fuente de verdad para calcular los bloques elimina la duplicación de datos que existía en la iteración anterior. Con los tres ajustes de esta ronda —granularidad leída del servidor, corrección del manejo de sesión y verificación explícita del flag interno en autorización— este diseño queda técnicamente defendible frente a los requisitos del SRS.[^6_1]

<div align="center">⁂</div>

[^6_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf


---

# Verifica ahora: Documento de Arquitectura y Diseño Técnico: ReservaYa

Este documento define la arquitectura distribuida serverless, el stack tecnológico y la ruta de desarrollo para la plataforma multi-tenant de reservas, incorporando validaciones atómicas de concurrencia alineadas al grid de horarios, almacenamiento optimizado en costos y el flujo integral de pagos (MVP).

1. Stack Tecnológico
Frontend (Portal y Panel): Angular con Angular Universal (SSR) o prerenderizado estático. Diseño web responsive bilingüe (español/inglés) garantizando que la URL pública sea indexable por motores de búsqueda y funcional sin depender de JavaScript en el cliente (RNF-15). Se prioriza web sobre aplicación nativa en esta fase.
Backend Core: Node.js desplegado en funciones AWS Lambda para escalabilidad independiente del tráfico.
Base de Datos: MongoDB Atlas. Colecciones con el campo obligatorio tenant_id para garantizar aislamiento de datos (RN-1.2). Incorpora un modelo discretizado (slots) para control de concurrencia y diseño inmutable (append-only) para el Ledger financiero.
Autenticación y Autorización: Keycloak. (Nota técnica: Al no ser serverless y requerir un contenedor 24/7, se desplegará en plataformas PaaS de bajo costo como Railway o Render, asumiendo su costo operativo como parte de la infraestructura base).
Inteligencia Artificial y Mensajería: Integración de WhatsApp Business API con Amazon SQS como cola de mensajes y Groq para procesamiento de intenciones.
Notificaciones de Respaldo: Resend (Email/SMS) como canal secundario.
Pagos y Recaudo: PayU o Wompi integrados a través de interfaz abstracta.
Almacenamiento y Respaldos: Cloudflare R2 (compatible con API S3) para copias de seguridad, eliminando costos de transferencia de salida de AWS.
2. Flujo de Datos y Operación
A. Flujo del Sitio Web (Panel Administrativo y Portal Cliente)

El cliente accede al portal público del negocio.
Keycloak valida los roles o permite el flujo como invitado.
El frontend invoca la Lambda Core a través de API Gateway.
La Lambda valida la alineación del horario leyendo la configuración estrictamente desde la base de datos, calcula los bloques y los inserta en MongoDB apoyándose en un índice único compuesto para delegar al motor el rechazo estricto ante solapamientos.
El cliente acepta las políticas de Habeas Data y procede al pago del anticipo.
B. Flujo de Pagos, Comisiones y Saldo

Pagos Virtuales (Fase 1): Tras la aprobación de la pasarela, el backend retiene la comisión sobre el anticipo y asienta el registro en el Ledger inmutable.
Diseño para Fases Futuras: La liquidación automatizada (RN-5.7, RN-5.8) y la gestión de suspensión por saldo negativo (RN-5.9) quedan diseñadas para operar mediante Cron Jobs semanales en AWS EventBridge, implementables en fases posteriores.
3\. Modelo Entidad-Relación y Motor Anti-Cruce (MongoDB Atlas)
A. Colección tenants

\_id: ObjectId
tenant_id: String (Indexed, Unique)
plan: String - Define el modelo escalonado/freemium (RN-5.1).
settings: Object - Contiene configuraciones críticas: slot_granularity_minutes (granularidad dinámica de agenda), cancellation_tolerance_hours (RN-3.3), advance_payment_percentage (RN-5.2) y preferred_notification_channel(RF-4.2). Para prevenir vulnerabilidades en el índice anti-cruce, slot_granularity_minutes se bloquea para edición si el negocio tiene reservas futuras activas, o dispara una migración asíncrona para recalcular los time_slots si se altera.
timezone: String
currency: String
B. Colección appointments

\_id: ObjectId
tenant_id: String (Indexed)
professional_id: ObjectId (Indexed)
client_info: Object (Nombre, teléfono/correo, IP, User-Agent y timestamp de Habeas Data para auditoría RNF-13).
service_snapshot: Object (name, price, duration_minutes) - Fuente de verdad de las condiciones vigentes al agendar (RN-2.1).
start_time: ISODate (Almacenado en UTC, cumple RF-1.3).
status: String (pending_payment, confirmed, completed, no_show, cancelled, expired)
C. Colección time_slots (Rechazo Estricto de Concurrencia)

\_id: ObjectId
tenant_id: String
professional_id: ObjectId
slot_start: ISODate (UTC)
appointment_id: ObjectId
Índice Único Real: db.time_slots.createIndex({ tenant_id: 1, professional_id: 1, slot_start: 1 }, { unique: true }). Esta es la restricción de integridad de datos del motor: cualquier inserción simultánea en el mismo bloque generará un error E11000 comprobable, satisfaciendo RNF-02 ante concurrencia extrema.
4\. Desarrollo de AWS Lambdas en Node.js (Reglas Críticas)
A. Lambda de Gestión de Catálogo (Validación estricta de Tenant) Implementa validación temprana del token (RNF-03).

JavaScript
exports.handler = async (event) => {
const tenantId = event.requestContext?.authorizer?.tenant_id;
if (!tenantId) return { statusCode: 401, body: JSON.stringify({ error: "Unauthorized" }) };

```
try {
    const db = client.db('reservaya');
    const services = await db.collection('services').find({ tenant_id: tenantId, active: true }).toArray();
    return { statusCode: 200, body: JSON.stringify(services) };
} catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
}
```

};

B. Lambda del Motor Anti-Cruce (Validación de Servidor e Inserción)
Evita la vulnerabilidad de granularidad al consultar slot_granularity_minutes directamente desde MongoDB e impide fugas de sesión ejecutando validaciones previas al startSession.

JavaScript
exports.handler = async (event) => {
const { tenant_id, professional_id, start_time, client_info, service_snapshot } = JSON.parse(event.body);
const db = client.db('reservaya');

```
try {
    // 1. Lectura segura desde el servidor (nunca desde el cliente)
    const tenant = await db.collection('tenants').findOne({ tenant_id });
    const slotGranularityMs = tenant.settings.slot_granularity_minutes * 60000;
    const startTimeMs = new Date(start_time).getTime();
    
    // 2. Validación de grid previa a la sesión para evitar fugas de recursos
    if (startTimeMs % slotGranularityMs !== 0) {
        return { statusCode: 400, body: JSON.stringify({ error: "El horario no está alineado a la granularidad de la agenda." }) };
    }

    const session = client.startSession();
    try {
        let newApptId;
        await session.withTransaction(async () => {
            const duration = service_snapshot.duration_minutes;
            
            const result = await db.collection('appointments').insertOne({
                tenant_id, professional_id, service_snapshot, client_info,
                start_time: new Date(start_time),
                status: 'pending_payment', created_at: new Date()
            }, { session });
            
            newApptId = result.insertedId;
            
            const slots = [];
            let currentSlot = startTimeMs;
            const endSlot = startTimeMs + (duration * 60000);
            
            while (currentSlot < endSlot) {
                slots.push({
                    tenant_id, professional_id, 
                    slot_start: new Date(currentSlot), 
                    appointment_id: newApptId
                });
                currentSlot += slotGranularityMs;
            }
            
            await db.collection('time_slots').insertMany(slots, { session });
        });

        return { statusCode: 201, body: JSON.stringify({ appointment_id: newApptId }) };
    } finally {
        await session.endSession(); // Cierre garantizado
    }
} catch (error) {
    const isConflict = error.code === 11000; 
    return { statusCode: isConflict ? 409 : 500, body: JSON.stringify({ message: isConflict ? "Horario no disponible." : error.message }) };
}
```

};

C. Expiración Lógica de Pagos y Liberación de Slots Un evento programado en AWS EventBridge activa una Lambda cada minuto para liberar reservas no pagadas (RNF-21). Para evitar la inconsistencia de citas expiradas con slots bloqueados (o viceversa), la Lambda procesa los vencimientos ejecutando el cambio de estado (status: expired en appointments) y la eliminación de los registros correspondientes en time_slots estrictamente dentro de una única transacción ACID (session.withTransaction).

D. Lógica Síncrona de Revocación de Accesos (Defensa en Profundidad) Dado que Keycloak (sistema externo) no puede participar en una transacción ACID de MongoDB, se emplea un patrón de orquestación estructurado para cumplir RN-2.4 sin abrir ventanas de vulnerabilidad:

Transacción Core: Se ejecuta la operación en MongoDB actualizando el recurso del profesional con active: false y etiquetando sus citas futuras como needs_reassignment.
Reintento de Orquestación: Se envía un evento a una cola SQS con backoff exponencial para ejecutar la revocación externa en la API de Keycloak, garantizando la eventual consistencia ante caídas de red.
Seguridad de Capa Doble: Para cubrir la ventana de tiempo donde el token de Keycloak sigue vivo y la revocación no ha sincronizado, todo endpoint protegido valida obligatoriamente el flag active: true en MongoDB. Esto asegura de forma determinista que un profesional revocado no pueda ejecutar operaciones críticas, incluso si su JWT aún no ha expirado.

Este documento cierra correctamente los tres pendientes de la ronda anterior. Ya no encuentro fallas estructurales de fondo; lo que queda son refinamientos opcionales de robustez, no errores que comprometan el cumplimiento del SRS.

## Confirmación de las correcciones

La lectura de `slot_granularity_minutes` ahora ocurre desde `tenants.settings` en el servidor, no desde el payload del cliente, cerrando la vulnerabilidad de granularidad inconsistente que señalé. La validación de alineación al grid se ejecuta antes de `client.startSession()`, y el `finally` con `session.endSession()` queda correctamente anidado dentro del bloque que sí abre la sesión, así que no hay fuga de recursos en ningún camino de retorno. El patrón de "seguridad de capa doble" para la revocación —Mongo primero, cola SQS con backoff para Keycloak después, y verificación obligatoria del flag `active` en cada endpoint— es la forma correcta de manejar consistencia eventual entre dos sistemas que no comparten transacción, y cierra la ventana de token válido que había señalado antes.

## Detalles menores que valen la pena anotar, sin ser bloqueantes

La migración asíncrona de `time_slots` al cambiar `slot_granularity_minutes` no especifica qué pasa con nuevas reservas mientras la migración está en curso; conviene aclarar si el tenant queda temporalmente bloqueado para nuevas reservas durante ese proceso, para evitar que una reserva entre con la granularidad nueva mientras aún existen slots calculados con la vieja.

No hay protección contra reintentos de red del propio cliente HTTP: si el frontend reenvía el mismo `POST` de reserva por timeout, hoy se crearían dos citas distintas (cada una válida individualmente, sin overlap entre sí si son horarios distintos, pero duplicadas si el usuario intentaba la misma). Es una mejora opcional, no un defecto del anti-cruce: añadir una clave de idempotencia (UUID generado en el cliente) evitaría reservas duplicadas por reintento.

La verificación de `active: true` en cada solicitud agrega una lectura a MongoDB por request; a la escala de un MVP esto es intrascendente, pero si el proyecto crece conviene cachear ese flag con un TTL corto (o incluirlo como claim de corta duración en el JWT, refrescado periódicamente) para no duplicar esa consulta en cada endpoint protegido.

## Veredicto

Con esta versión, el diseño ya sostiene una argumentación técnica verificable frente a RNF-02, RNF-03, RNF-21, RN-1.1, RN-2.1, RN-2.4, RN-3.3 y RN-5.1/5.2. Es un buen punto para congelar esta sección del documento de arquitectura y avanzar a la siguiente parte del proyecto; los tres puntos que dejo arriba son pulidos de producción, no correcciones urgentes para la entrega académica.[^7_1]

<div align="center">⁂</div>

[^7_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf


---

# Revisa ahora:

Documento de Arquitectura y Diseño Técnico: ReservaYa

Este documento define la arquitectura distribuida serverless, el stack tecnológico y la ruta de desarrollo para la plataforma multi-tenant de reservas, incorporando validaciones atómicas de concurrencia alineadas al grid de horarios, almacenamiento optimizado en costos y el flujo integral de pagos (MVP).

1. Stack Tecnológico
Frontend (Portal y Panel): Angular con Angular Universal (SSR) o prerenderizado estático. Diseño web responsive bilingüe (español/inglés) garantizando que la URL pública sea indexable por motores de búsqueda y funcional sin depender de JavaScript en el cliente (RNF-15). Se prioriza web sobre aplicación nativa en esta fase.
Backend Core: Node.js desplegado en AWS Lambda para escalabilidad independiente del tráfico.
Base de Datos: MongoDB Atlas. Colecciones con el campo obligatorio tenant_id para garantizar aislamiento de datos (RN-1.2). Incorpora un modelo discretizado (slots) para control de concurrencia y diseño inmutable (append-only) para el Ledger financiero.
Autenticación y Autorización: Keycloak. (Nota técnica: Al no ser serverless y requerir un contenedor 24/7, se desplegará en plataformas PaaS de bajo costo como Railway o Render, asumiendo su costo operativo como parte de la infraestructura base).
Inteligencia Artificial y Mensajería: Integración de WhatsApp Business API con Amazon SQS como cola de mensajes y Groq para procesamiento de intenciones.
Notificaciones de Respaldo: Resend (Email/SMS) como canal secundario.
Pagos y Recaudo: PayU o Wompi integrados a través de interfaz abstracta.
Almacenamiento y Respaldos: Cloudflare R2 (compatible con API S3) para copias de seguridad, eliminando costos de transferencia de salida de AWS.
2. Flujo de Datos y Operación
A. Flujo del Sitio Web (Panel Administrativo y Portal Cliente)

El cliente accede al portal público del negocio.
Keycloak valida los roles o permite el flujo como invitado.
El frontend invoca la Lambda Core a través de API Gateway adjuntando una clave de idempotencia (idempotency_key) para prevenir reservas duplicadas por reintentos de red.
La Lambda valida la alineación del horario leyendo la configuración estrictamente desde la base de datos, calcula los bloques y los inserta en MongoDB apoyándose en un índice único compuesto para delegar al motor el rechazo estricto ante solapamientos.
El cliente acepta las políticas de Habeas Data y procede al pago del anticipo.
B. Flujo de Pagos, Comisiones y Saldo

Pagos Virtuales (Fase 1): Tras la aprobación de la pasarela, el backend retiene la comisión sobre el anticipo y asienta el registro en el Ledger inmutable.
Diseño para Fases Futuras: La liquidación automatizada (RN-5.7, RN-5.8) y la gestión de suspensión por saldo negativo (RN-5.9) quedan diseñadas para operar mediante Cron Jobs semanales en AWS EventBridge, implementables en fases posteriores.
3\. Modelo Entidad-Relación y Motor Anti-Cruce (MongoDB Atlas)
A. Colección tenants

\_id: ObjectId
tenant_id: String (Indexed, Unique)
plan: String - Define el modelo escalonado/freemium (RN-5.1).
settings: Object - Contiene configuraciones críticas: slot_granularity_minutes (granularidad dinámica de agenda), cancellation_tolerance_hours (RN-3.3), advance_payment_percentage (RN-5.2) y preferred_notification_channel(RF-4.2). Para prevenir vulnerabilidades, slot_granularity_minutes se bloquea para edición si el negocio tiene reservas futuras activas, o dispara una migración asíncrona para recalcular los time_slots si se altera (suspendiendo temporalmente la creación de nuevas reservas para el tenant durante el proceso para evitar inconsistencias cruzadas).
timezone: String
currency: String
B. Colección appointments

\_id: ObjectId
tenant_id: String (Indexed)
professional_id: ObjectId (Indexed)
idempotency_key: String (Indexed, Unique sparse) - Previene duplicidad si el cliente HTTP reintenta la misma petición por timeout.
client_info: Object (Nombre, teléfono/correo, IP, User-Agent y timestamp de Habeas Data para auditoría RNF-13).
service_snapshot: Object (name, price, duration_minutes) - Fuente de verdad de las condiciones vigentes al agendar (RN-2.1).
start_time: ISODate (Almacenado en UTC, cumple RF-1.3).
status: String (pending_payment, confirmed, completed, no_show, cancelled, expired)
C. Colección time_slots (Rechazo Estricto de Concurrencia)

\_id: ObjectId
tenant_id: String
professional_id: ObjectId
slot_start: ISODate (UTC)
appointment_id: ObjectId
Índice Único Real: db.time_slots.createIndex({ tenant_id: 1, professional_id: 1, slot_start: 1 }, { unique: true }). Esta es la restricción de integridad de datos del motor: cualquier inserción simultánea en el mismo bloque generará un error E11000 comprobable, satisfaciendo RNF-02 ante concurrencia extrema.
4\. Desarrollo de AWS Lambdas en Node.js (Reglas Críticas)
A. Lambda de Gestión de Catálogo (Validación estricta de Tenant) Implementa validación temprana del token (RNF-03).

JavaScript
exports.handler = async (event) => {
const tenantId = event.requestContext?.authorizer?.tenant_id;
if (!tenantId) return { statusCode: 401, body: JSON.stringify({ error: "Unauthorized" }) };

```
try {
    const db = client.db('reservaya');
    const services = await db.collection('services').find({ tenant_id: tenantId, active: true }).toArray();
    return { statusCode: 200, body: JSON.stringify(services) };
} catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
}
```

};

B. Lambda del Motor Anti-Cruce (Validación de Servidor, Inserción e Idempotencia)
Evita la vulnerabilidad de granularidad al consultar slot_granularity_minutes directamente desde MongoDB e impide fugas de sesión ejecutando validaciones previas al startSession.

JavaScript
exports.handler = async (event) => {
const { tenant_id, professional_id, start_time, client_info, service_snapshot, idempotency_key } = JSON.parse(event.body);
const db = client.db('reservaya');

```
try {
    // 0. Protección contra reintentos HTTP (Idempotencia)
    const existingAppt = await db.collection('appointments').findOne({ idempotency_key });
    if (existingAppt) {
        return { statusCode: 200, body: JSON.stringify({ appointment_id: existingAppt._id, message: "Reserva previamente registrada." }) };
    }

    // 1. Lectura segura desde el servidor (nunca desde el cliente)
    const tenant = await db.collection('tenants').findOne({ tenant_id });
    const slotGranularityMs = tenant.settings.slot_granularity_minutes * 60000;
    const startTimeMs = new Date(start_time).getTime();
    
    // 2. Validación de grid previa a la sesión para evitar fugas de recursos
    if (startTimeMs % slotGranularityMs !== 0) {
        return { statusCode: 400, body: JSON.stringify({ error: "El horario no está alineado a la granularidad de la agenda." }) };
    }

    const session = client.startSession();
    try {
        let newApptId;
        await session.withTransaction(async () => {
            const duration = service_snapshot.duration_minutes;
            
            const result = await db.collection('appointments').insertOne({
                tenant_id, professional_id, service_snapshot, client_info, idempotency_key,
                start_time: new Date(start_time),
                status: 'pending_payment', created_at: new Date()
            }, { session });
            
            newApptId = result.insertedId;
            
            const slots = [];
            let currentSlot = startTimeMs;
            const endSlot = startTimeMs + (duration * 60000);
            
            while (currentSlot < endSlot) {
                slots.push({
                    tenant_id, professional_id, 
                    slot_start: new Date(currentSlot), 
                    appointment_id: newApptId
                });
                currentSlot += slotGranularityMs;
            }
            
            await db.collection('time_slots').insertMany(slots, { session });
        });

        return { statusCode: 201, body: JSON.stringify({ appointment_id: newApptId }) };
    } finally {
        await session.endSession(); // Cierre garantizado
    }
} catch (error) {
    const isConflict = error.code === 11000; 
    return { statusCode: isConflict ? 409 : 500, body: JSON.stringify({ message: isConflict ? "Horario no disponible." : error.message }) };
}
```

};

C. Expiración Lógica de Pagos y Liberación de Slots Un evento programado en AWS EventBridge activa una Lambda cada minuto para liberar reservas no pagadas (RNF-21). Para evitar la inconsistencia de citas expiradas con slots bloqueados (o viceversa), la Lambda procesa los vencimientos ejecutando el cambio de estado (status: expired en appointments) y la eliminación de los registros correspondientes en time_slots estrictamente dentro de una única transacción ACID (session.withTransaction).

D. Lógica Síncrona de Revocación de Accesos (Defensa en Profundidad) Dado que Keycloak (sistema externo) no puede participar en una transacción ACID de MongoDB, se emplea un patrón de orquestación estructurado para cumplir RN-2.4 sin abrir ventanas de vulnerabilidad:

Transacción Core: Se ejecuta la operación en MongoDB actualizando el recurso del profesional con active: false y etiquetando sus citas futuras como needs_reassignment.
Reintento de Orquestación: Se envía un evento a una cola SQS con backoff exponencial para ejecutar la revocación externa en la API de Keycloak, garantizando la eventual consistencia ante caídas de red.
Seguridad de Capa Doble: Para cubrir la ventana de tiempo donde el token de Keycloak sigue vivo y la revocación no ha sincronizado, todo endpoint protegido valida obligatoriamente el flag active: true en MongoDB. (Para mitigar el impacto en el rendimiento de esta lectura adicional, este flag se cachea en memoria con un TTL corto o se inyecta como un claim de corta duración en el propio JWT, balanceando seguridad estricta y eficiencia).

Este documento resuelve correctamente los puntos menores que dejé pendientes (idempotencia, migración con bloqueo temporal, y política de caché para el flag `active`). Pero al implementar la idempotencia aparece un bug concreto y verificable en el manejo de errores que vale la pena corregir antes de darlo por cerrado.

## El bug: dos significados distintos de "E11000" tratados igual

El `catch` final solo pregunta `error.code === 11000` y, si es así, responde siempre `409 - "Horario no disponible"`. Pero ahora hay **dos índices únicos distintos** que pueden lanzar ese mismo código: el de `time_slots` (verdadero conflicto de horario) y el de `appointments.idempotency_key` (reintento legítimo del mismo cliente). Si un cliente reenvía la misma petición por timeout y, en la breve ventana entre el `findOne` inicial de idempotencia y el `insertOne`, otra copia de la misma solicitud ya insertó el documento, la segunda recibirá el mismo error 11000 pero por la clave de idempotencia, no por solapamiento de horario. Con el código actual, a ese cliente se le diría falsamente "Horario no disponible" cuando en realidad su reserva sí se creó. Hay que inspeccionar `error.keyPattern` o el texto del mensaje de error para distinguir cuál índice disparó el conflicto: si es `idempotency_key`, se debe recuperar y devolver la cita existente (200, igual que en el chequeo inicial); solo si es `time_slots` corresponde el 409.

## Consistencia menor: alcance del índice de idempotencia

El índice único de `idempotency_key` está definido de forma global (`Unique sparse`), mientras que todos los demás índices del diseño siguen el patrón de aislamiento por tenant (`{tenant_id, ...}`) en línea con RN-1.2. Por coherencia y para descartar por completo cualquier colisión cruzada entre tenants (aunque sea estadísticamente improbable con UUIDs), conviene declararlo como `{tenant_id: 1, idempotency_key: 1}` único, igual que el resto del esquema.

## Sobre el TTL de caché del flag `active`

La mitigación de rendimiento (cachear `active` en memoria o como claim corto en el JWT) es válida, pero "TTL corto" es una idea, no una especificación verificable. Vale la pena fijar un número concreto en el documento —por ejemplo, 30-60 segundos de caché o un access token de vida corta— para que la ventana máxima de inconsistencia entre revocación y efecto real quede acotada y sea auditable, en el mismo espíritu medible que exige el resto de los RNF del SRS.[^8_1]

## Lo que ya quedó bien resuelto

La migración de `slot_granularity_minutes` ahora suspende explícitamente nuevas reservas del tenant durante el recálculo, cerrando la inconsistencia cruzada que señalé. El manejo de sesión sigue siendo correcto (validación de grid antes de `startSession`, cierre garantizado en `finally`). Y el patrón de idempotencia en sí —verificar antes de escribir, más un índice único como respaldo real ante condiciones de carrera— es la estrategia correcta; solo falta que el manejo de la excepción diferencie sus dos causas posibles.

Con el ajuste del `catch` para distinguir el origen del `E11000` y la precisión del TTL de caché, este diseño queda completo y defendible frente a los requisitos funcionales, no funcionales y reglas de negocio del SRS.

<div align="center">⁂</div>

[^8_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf


---

# Revisa el planteamiento ahora: Aquí tienes el planteamiento de base de datos aislado, con las tres colecciones de MongoDB Atlas, sus campos, índices y relaciones.

Colección tenants
Es la entidad raíz: cada negocio registrado en la plataforma.
CampoTipoDescripción
\_id
ObjectId
Identificador interno del documento
tenant_id
String (Indexed, Unique)
Identificador público del negocio, usado por todas las demás colecciones para aislar sus datos
plan
String
Modelo escalonado/freemium
settings
Object
slot_granularity_minutes, cancellation_tolerance_hours, advance_payment_percentage, preferred_notification_channel
timezone
String
Zona horaria del negocio
currency
String
Moneda en la que opera el negocio
Regla de mutación crítica: slot_granularity_minutes se bloquea para edición si hay reservas futuras activas, o dispara una migración asíncrona que recalcula time_slots y suspende temporalmente nuevas reservas del tenant mientras corre.
Colección appointments
Representa cada cita agendada por un cliente.
CampoTipoDescripción
\_id
ObjectId
Identificador de la cita
tenant_id
String (Indexed)
Relación con tenants.tenant_id (1 tenant → N appointments)
professional_id
ObjectId (Indexed)
Relación con el profesional que atiende (1 profesional → N appointments)
idempotency_key
String (Indexed)
Previene duplicidad ante reintentos HTTP
client_info
Object
Nombre, teléfono/correo, IP, User-Agent, timestamp de Habeas Data
service_snapshot
Object
name, price, duration_minutes — copia congelada del servicio al momento de agendar
start_time
ISODate (UTC)
Hora de inicio de la cita
status
String
pending_payment, confirmed, completed, no_show, cancelled, expired
Índice único: { tenant_id: 1, idempotency_key: 1 }, con partialFilterExpression: { idempotency_key: { \$exists: true } }. Es compuesto por tenant (no global) para respetar el aislamiento multi-tenant, y usa filtro parcial en vez de sparse porque un sparse compuesto solo omite un documento cuando faltan todos sus campos indexados —como tenant_id siempre existe, nunca se activaría esa exclusión.
Colección time_slots
Es la tabla de control de concurrencia: cada bloque discreto de tiempo que ocupa una cita.
CampoTipoDescripción
\_id
ObjectId
Identificador del bloque
tenant_id
String
Relación con tenants.tenant_id
professional_id
ObjectId
Relación con el profesional
slot_start
ISODate (UTC)
Inicio del bloque discretizado
appointment_id
ObjectId
Relación con appointments.\_id (1 appointment → N time_slots, uno por cada bloque de slot_granularity_minutes que dura el servicio)
Índice único: { tenant_id: 1, professional_id: 1, slot_start: 1 }. Es la restricción real de anti-solapamiento: cualquier intento de insertar el mismo bloque para el mismo profesional en el mismo tenant produce un error E11000, delegando al motor de base de datos —no a lógica de aplicación— el rechazo de concurrencia.
Relaciones entre entidades
tenants (1) ──────< (N) appointments
tenants (1) ──────< (N) time_slots
appointments (1) ──< (N) time_slots [una cita ocupa varios bloques según su duración]
professional_id ──< (N) appointments [referenciado, sin colección "professionals" separada en este alcance]
professional_id ──< (N) time_slots
Todas las relaciones son por referencia (no embebidas), y todas pasan obligatoriamente por tenant_id, que actúa como clave de particionamiento lógico en las tres colecciones. No hay relaciones cruzadas entre tenants: ninguna consulta puede combinar documentos de dos tenant_id distintos, lo que materializa el aislamiento exigido por la regla de negocio de multi-tenencia.
Si quieres, te lo entrego también como PDF o como diagrama entidad-relación visual.

El razonamiento sobre el índice parcial de `idempotency_key` es correcto y demuestra buen entendimiento de MongoDB: en efecto, un índice `sparse` compuesto solo excluye un documento cuando **todos** sus campos indexados faltan, no cuando falta solo uno. Como `tenant_id` siempre existe, un `sparse` nunca excluiría los documentos sin `idempotency_key`, así que `partialFilterExpression: { idempotency_key: { $exists: true } }` es la solución técnicamente adecuada, no una alternativa cosmética. Ese punto queda bien resuelto.

## Faltan dos campos que otras partes del propio diseño ya necesitan

`appointments` no tiene `created_at`. La Lambda de expiración que ustedes mismos diseñaron en la ronda anterior depende de ese campo para calcular qué citas en `pending_payment` llevan más de `cancellation_tolerance_hours`/15 minutos sin pago (RNF-21); sin `created_at` esa lógica no tiene de dónde leer la antigüedad de la reserva. Hay que reincorporarlo.

Tampoco aparece `payment_reference` (o un campo equivalente para el identificador de transacción de PayU/Wompi). El webhook de la pasarela necesita algo con qué localizar la cita a confirmar cuando el pago se aprueba, y ese campo es también la base de la trazabilidad que exige RNF-19 (registrar el 100% de transacciones con id único). Sin él, la conciliación pago-cita no tiene ancla en el esquema.

## El alcance "aislado" es razonable, pero hay que dejarlo explícito como parcial

Quitar `professionals` y `services` de esta vista está bien si el objetivo es enfocarse en el subsistema de concurrencia, y el propio documento lo aclara ("sin colección professionals separada en este alcance"). Pero si esto se convierte en el esquema definitivo del proyecto, hace falta recuperar esas colecciones, porque varias reglas dependen de ellas: RN-2.2 (un profesional solo atiende servicios habilitados), RN-2.3 (bloqueos de horario del profesional), RN-2.4 (reasignación al revocar acceso) y RF-2.4 (bloquear fechas) no tienen dónde vivir sin un documento de profesional con su propio `schedule`, `active` y `services_ids`. Vale la pena rotular este documento como "vista parcial: subsistema anti-cruce" para que no se confunda con el modelo completo.

## Se perdió la referencia directa al servicio de origen

`service_snapshot` congela `name`, `price` y `duration_minutes`, lo cual cumple bien RN-2.1, pero al no conservar también un `service_id` de referencia, se pierde la capacidad de agrupar citas por servicio real para RF-2.5 (panel de analítica con "servicios más solicitados"). Agrupar por el string `name` embebido es frágil ante ediciones de nombre o traducciones. Recomiendo mantener ambos: `service_id: ObjectId` (para analítica y trazabilidad) junto con `service_snapshot` (para congelar condiciones históricas), que es justamente el patrón que ya tenían en versiones anteriores.

## Índice adicional recomendado para consultas frecuentes

El único índice de `appointments` mencionado es el compuesto de idempotencia. Para vistas como "historial del cliente" (RF-3.4) o "agenda del profesional" (panel del dueño/profesional), conviene un índice adicional `{tenant_id: 1, professional_id: 1, start_time: 1}` sobre `appointments`, para no depender de pasar siempre primero por `time_slots` y hacer un segundo `find` por `appointment_id` cada vez que se necesite listar citas por fecha.

Con esos dos campos (`created_at`, `payment_reference`), la reincorporación de `service_id` junto al snapshot, y la aclaración de que este es un recorte del subsistema anti-cruce, el modelo queda consistente con el resto de las decisiones ya validadas en las rondas anteriores.

---

# Revisa este: Aquí tienes esa misma respuesta corregida, con las cinco colecciones completas en vez de tres, y los campos e índices que faltaban.

Colección tenants
Es la entidad raíz: cada negocio registrado en la plataforma.
CampoTipoDescripción
\_id
ObjectId
Identificador interno del documento
tenant_id
String (Indexed, Unique)
Identificador público del negocio, usado por todas las demás colecciones para aislar sus datos
plan
String
Modelo escalonado/freemium
settings.slot_granularity_minutes
Number
Granularidad de la agenda
settings.cancellation_tolerance_hours
Number
Ventana límite para cancelar/reprogramar una cita confirmada sin perder el anticipo
settings.payment_timeout_minutes
Number
Tiempo máximo que una cita permanece en pending_payment antes de liberarse automáticamente. Es un reloj distinto a cancellation_tolerance_hours: uno rige cancelaciones de citas confirmadas, el otro rige la expiración por falta de pago (valor sugerido: 15)
settings.advance_payment_percentage
Number
Porcentaje del anticipo exigido al agendar
settings.preferred_notification_channel
String
Canal preferido de notificación
timezone
String
Zona horaria del negocio
currency
String
Moneda en la que opera el negocio
Regla de mutación crítica: slot_granularity_minutes se bloquea para edición si hay reservas futuras activas, o dispara una migración asíncrona que recalcula time_slots y suspende temporalmente nuevas reservas del tenant mientras corre.
Colección services
Catálogo de servicios de cada negocio. No puede omitirse: la Lambda de catálogo ya la consulta, y RNF-08 exige que un servicio retirado deje de listarse en menos de 1 minuto.
CampoTipoDescripción
\_id
ObjectId
Identificador del servicio
tenant_id
String (Indexed)
Negocio al que pertenece
name
String
Nombre visible
price
Number
Precio vigente
duration_minutes
Number
Duración estándar
active
Boolean (Indexed)
Retirarlo del catálogo no invalida citas ya agendadas bajo sus condiciones previas (RN-2.1)
Índice: { tenant_id: 1, active: 1 }.
Colección professionals
Sin esta colección no hay dónde vivir RN-2.2 (servicios habilitados), RN-2.3/RF-2.4 (bloqueo de horarios) ni RN-2.4 (reasignación al revocar acceso).
CampoTipoDescripción
\_id
ObjectId
Identificador del profesional
tenant_id
String (Indexed)
Negocio al que pertenece
name
String
Nombre del profesional
services_ids
Array\<ObjectId>
Servicios que está habilitado para atender
blocked_slots
Array\<Object>
Fechas/horarios bloqueados por el negocio o por el propio profesional
active
Boolean (Indexed)
Al revocarse (false), sus citas futuras se etiquetan needs_reassignment
keycloak_user_id
String (Indexed)
Referencia al usuario en Keycloak para la orquestación de revocación
Colección appointments
Representa cada cita agendada por un cliente.
CampoTipoDescripción
\_id
ObjectId
Identificador de la cita
tenant_id
String (Indexed)
Relación con tenants.tenant_id (1 tenant → N appointments)
professional_id
ObjectId (Indexed)
Relación con el profesional que atiende
service_id
ObjectId (Indexed)
Referencia estable al servicio real, para agrupar por servicio en analítica (RF-2.5) sin depender de un string embebido
service_snapshot
Object
name, price, duration_minutes — copia congelada del servicio al momento de agendar (RN-2.1)
idempotency_key
String (Indexed)
Previene duplicidad ante reintentos HTTP
payment_reference
String (Indexed)
Identificador de la transacción en la pasarela (PayU/Wompi); ancla para el webhook de confirmación y para la trazabilidad de RNF-19
client_info
Object
Nombre, teléfono/correo, IP, User-Agent, timestamp de Habeas Data
start_time
ISODate (UTC)
Hora de inicio de la cita
created_at
ISODate (UTC)
Timestamp de creación; usado por la Lambda de expiración para calcular la antigüedad de una cita en pending_payment (RNF-21)
status
String
pending_payment, confirmed, completed, no_show, cancelled, expired
Índices:
{ tenant_id: 1, idempotency_key: 1 }, único, con partialFilterExpression: { idempotency_key: { \$exists: true } } (no sparse, porque un sparse compuesto solo excluye documentos cuando faltan todos sus campos, y tenant_id siempre existe).
{ tenant_id: 1, professional_id: 1, start_time: 1 }, para listar la agenda del profesional/dueño sin pasar siempre por time_slots.
{ tenant_id: 1, "client_info.phone": 1, start_time: 1 }, para el historial de citas del cliente (RF-3.4).
Colección time_slots
Tabla de control de concurrencia: cada bloque discreto de tiempo que ocupa una cita.
CampoTipoDescripción
\_id
ObjectId
Identificador del bloque
tenant_id
String
Relación con tenants.tenant_id
professional_id
ObjectId
Relación con el profesional
slot_start
ISODate (UTC)
Inicio del bloque discretizado
appointment_id
ObjectId
Relación con appointments.\_id (1 appointment → N time_slots)
Índice único: { tenant_id: 1, professional_id: 1, slot_start: 1 }. Cualquier inserción simultánea en el mismo bloque produce E11000, delegando el rechazo de concurrencia al motor.
Relaciones entre entidades
tenants (1) ──────< (N) services
tenants (1) ──────< (N) professionals
tenants (1) ──────< (N) appointments
tenants (1) ──────< (N) time_slots
services (1) ─────< (N) appointments [vía service_id, con snapshot congelado]
professionals (1) ─< (N) appointments [vía professional_id]
professionals (1) ─< (N) time_slots [vía professional_id]
appointments (1) ──< (N) time_slots [una cita ocupa varios bloques según su duración]
Todas las relaciones son por referencia (no embebidas), y todas pasan obligatoriamente por tenant_id, que actúa como clave de particionamiento lógico en las cinco colecciones. No hay relaciones cruzadas entre tenants: ninguna consulta puede combinar documentos de dos tenant_id distintos, lo que materializa el aislamiento exigido por la regla de negocio de multi-tenencia.

El salto de tres a cinco colecciones tapa bien los huecos que señalé antes (`services`, `professionals`, `service_id`, `payment_reference`, `created_at`, e índices para agenda e historial). Pero al reconstruir el modelo completo aparece una ausencia que ya habíamos resuelto en rondas anteriores y que aquí desapareció, más dos vacíos nuevos dentro de `professionals`.

## Falta el Ledger, y es una regresión real

Este modelo de "cinco colecciones completas" no incluye la colección `ledger` inmutable que se estableció como pieza central para registrar comisiones y trazabilidad financiera. Sin ella, **RNF-19** (registrar el 100% de transacciones aprobadas, rechazadas o reembolsadas con identificador único, verificable por auditoría) y **RF-4.5** (calcular y retener automáticamente la comisión antes de acreditar el saldo del negocio) no tienen dónde asentarse: `appointments.payment_reference` guarda solo la referencia de la pasarela para una cita puntual, no un historial acumulado de comisiones, reembolsos ni el saldo del negocio que alimenta el flujo de liquidación semanal ya diseñado en secciones anteriores del documento de arquitectura. Hay que reincorporar `ledger` como sexta colección, con su estructura ya validada (`transaction_id`, `appointment_id`, `type`, `amount`, `status`).

## `professionals` no tiene horario laboral general, solo excepciones

`blocked_slots` representa bloqueos puntuales (vacaciones, ausencias), pero no existe un campo que defina la disponibilidad recurrente base del profesional (por ejemplo, "lunes a viernes 9:00-17:00"). RF-2.3 exige explícitamente "asignarles horarios de trabajo", que es un concepto distinto de bloquear excepciones sobre un horario ya definido. Sin un campo `schedule` (algo como un objeto por día de la semana con rangos de disponibilidad), el sistema no tiene una fuente para calcular qué horarios ofrecer al cliente en el portal; solo sabría qué está explícitamente bloqueado, no qué está genuinamente disponible. Conviene añadir `schedule: Object` (horarios por día) junto a `blocked_slots` como capa de excepciones sobre ese horario base.

## El campo de contacto del cliente necesita definirse con más precisión

El índice `{tenant_id, "client_info.phone", start_time}` para el historial (RF-3.4) asume que todos los clientes tienen `phone`, pero RN-3.1 permite identificarse con "teléfono **o** correo". Un cliente que reserva solo con correo no quedaría cubierto por ese índice, y su historial sería difícil de recuperar de forma consistente. Recomiendo definir explícitamente los subcampos de `client_info` (`name`, `phone`, `email`, `habeas_data_accepted_at`, `ip`, `user_agent`) y crear el índice también sobre `client_info.email`, o normalizar ambos en un único campo `contact_key` que siempre exista. Adicionalmente, si el cliente reserva con cuenta registrada (RF-3.2 lo permite), conviene guardar también un `client_id` (referencia a Keycloak, igual que `keycloak_user_id` en `professionals`) para vincular su historial de forma robusta, sin depender de que el teléfono o correo se escriba siempre igual.

## Pendiente menor: de dónde sale el porcentaje de comisión del `plan`

`tenants.plan` guarda el nombre del plan (string), pero no hay un lugar donde se defina qué porcentaje de comisión corresponde a cada plan (RN-5.1 exige un modelo escalonado por plan/volumen). Si ese mapeo vive hardcodeado dentro del código de la Lambda, entra en conflicto con el espíritu de mantenibilidad de RNF-04/RNF-05 (evitar cambios que requieran nuevo despliegue). Conviene una colección pequeña `plans` (o un objeto de configuración global) que relacione `plan → commission_rate`, consultable desde la Lambda igual que ya se hace con `tenant.settings`.

## Lo que ya quedó bien resuelto

La separación entre `payment_timeout_minutes` (expiración por falta de pago) y `cancellation_tolerance_hours` (plazo de cancelación de una cita ya confirmada) elimina la ambigüedad que existía antes entre RNF-21 y RN-3.3. La reincorporación de `service_id` junto a `service_snapshot` resuelve el vacío de analítica de RF-2.5 sin sacrificar la congelación histórica de RN-2.1. Y los dos índices nuevos en `appointments` (agenda por profesional, historial por contacto) responden directamente a necesidades de consulta reales del panel administrativo y del portal del cliente.

---

# Corrige:

Aquí tienes esa misma respuesta corregida, con las cinco colecciones completas en vez de tres, y los campos e índices que faltaban.
Colección tenants
Es la entidad raíz: cada negocio registrado en la plataforma.
CampoTipoDescripción
\_id
ObjectId
Identificador interno del documento
tenant_id
String (Indexed, Unique)
Identificador público del negocio, usado por todas las demás colecciones para aislar sus datos
plan
String
Modelo escalonado/freemium
settings.slot_granularity_minutes
Number
Granularidad de la agenda
settings.cancellation_tolerance_hours
Number
Ventana límite para cancelar/reprogramar una cita confirmada sin perder el anticipo
settings.payment_timeout_minutes
Number
Tiempo máximo que una cita permanece en pending_payment antes de liberarse automáticamente. Es un reloj distinto a cancellation_tolerance_hours: uno rige cancelaciones de citas confirmadas, el otro rige la expiración por falta de pago (valor sugerido: 15)
settings.advance_payment_percentage
Number
Porcentaje del anticipo exigido al agendar
settings.preferred_notification_channel
String
Canal preferido de notificación
timezone
String
Zona horaria del negocio
currency
String
Moneda en la que opera el negocio
Regla de mutación crítica: slot_granularity_minutes se bloquea para edición si hay reservas futuras activas, o dispara una migración asíncrona que recalcula time_slots y suspende temporalmente nuevas reservas del tenant mientras corre.
Colección services
Catálogo de servicios de cada negocio. No puede omitirse: la Lambda de catálogo ya la consulta, y RNF-08 exige que un servicio retirado deje de listarse en menos de 1 minuto.
CampoTipoDescripción
\_id
ObjectId
Identificador del servicio
tenant_id
String (Indexed)
Negocio al que pertenece
name
String
Nombre visible
price
Number
Precio vigente
duration_minutes
Number
Duración estándar
active
Boolean (Indexed)
Retirarlo del catálogo no invalida citas ya agendadas bajo sus condiciones previas (RN-2.1)
Índice: { tenant_id: 1, active: 1 }.
Colección professionals
Sin esta colección no hay dónde vivir RN-2.2 (servicios habilitados), RN-2.3/RF-2.4 (bloqueo de horarios) ni RN-2.4 (reasignación al revocar acceso).
CampoTipoDescripción
\_id
ObjectId
Identificador del profesional
tenant_id
String (Indexed)
Negocio al que pertenece
name
String
Nombre del profesional
services_ids
Array\<ObjectId>
Servicios que está habilitado para atender
blocked_slots
Array\<Object>
Fechas/horarios bloqueados por el negocio o por el propio profesional
active
Boolean (Indexed)
Al revocarse (false), sus citas futuras se etiquetan needs_reassignment
keycloak_user_id
String (Indexed)
Referencia al usuario en Keycloak para la orquestación de revocación
Colección appointments
Representa cada cita agendada por un cliente.
CampoTipoDescripción
\_id
ObjectId
Identificador de la cita
tenant_id
String (Indexed)
Relación con tenants.tenant_id (1 tenant → N appointments)
professional_id
ObjectId (Indexed)
Relación con el profesional que atiende
service_id
ObjectId (Indexed)
Referencia estable al servicio real, para agrupar por servicio en analítica (RF-2.5) sin depender de un string embebido
service_snapshot
Object
name, price, duration_minutes — copia congelada del servicio al momento de agendar (RN-2.1)
idempotency_key
String (Indexed)
Previene duplicidad ante reintentos HTTP
payment_reference
String (Indexed)
Identificador de la transacción en la pasarela (PayU/Wompi); ancla para el webhook de confirmación y para la trazabilidad de RNF-19
client_info
Object
Nombre, teléfono/correo, IP, User-Agent, timestamp de Habeas Data
start_time
ISODate (UTC)
Hora de inicio de la cita
created_at
ISODate (UTC)
Timestamp de creación; usado por la Lambda de expiración para calcular la antigüedad de una cita en pending_payment (RNF-21)
status
String
pending_payment, confirmed, completed, no_show, cancelled, expired
Índices:
{ tenant_id: 1, idempotency_key: 1 }, único, con partialFilterExpression: { idempotency_key: { \$exists: true } } (no sparse, porque un sparse compuesto solo excluye documentos cuando faltan todos sus campos, y tenant_id siempre existe).
{ tenant_id: 1, professional_id: 1, start_time: 1 }, para listar la agenda del profesional/dueño sin pasar siempre por time_slots.
{ tenant_id: 1, "client_info.phone": 1, start_time: 1 }, para el historial de citas del cliente (RF-3.4).
Colección time_slots
Tabla de control de concurrencia: cada bloque discreto de tiempo que ocupa una cita.
CampoTipoDescripción
\_id
ObjectId
Identificador del bloque
tenant_id
String
Relación con tenants.tenant_id
professional_id
ObjectId
Relación con el profesional
slot_start
ISODate (UTC)
Inicio del bloque discretizado
appointment_id
ObjectId
Relación con appointments.\_id (1 appointment → N time_slots)
Índice único: { tenant_id: 1, professional_id: 1, slot_start: 1 }. Cualquier inserción simultánea en el mismo bloque produce E11000, delegando el rechazo de concurrencia al motor.
Relaciones entre entidades
tenants (1) ──────< (N) services
tenants (1) ──────< (N) professionals
tenants (1) ──────< (N) appointments
tenants (1) ──────< (N) time_slots
services (1) ─────< (N) appointments [vía service_id, con snapshot congelado]
professionals (1) ─< (N) appointments [vía professional_id]
professionals (1) ─< (N) time_slots [vía professional_id]
appointments (1) ──< (N) time_slots [una cita ocupa varios bloques según su duración]
Todas las relaciones son por referencia (no embebidas), y todas pasan obligatoriamente por tenant_id, que actúa como clave de particionamiento lógico en las cinco colecciones. No hay relaciones cruzadas entre tenants: ninguna consulta puede combinar documentos de dos tenant_id distintos, lo que materializa el aislamiento exigido por la regla de negocio de multi-tenencia.

Este documento es exactamente el mismo que revisé en el mensaje anterior, palabra por palabra — no incorpora ninguno de los cuatro ajustes que señalé. Te los repito de forma resumida para que los apliques antes de la siguiente versión.

## Falta la colección `ledger`

Sigue sin aparecer. Sin ella no hay dónde registrar comisiones, reembolsos ni el saldo del negocio que exige **RNF-19** (trazabilidad del 100% de las transacciones con id único auditable) y **RF-4.5** (retención automática de comisión). `appointments.payment_reference` solo ancla el pago de una cita puntual con la pasarela; no sustituye un libro contable append-only. Hay que añadir `ledger` como sexta colección, reutilizando la estructura ya validada en rondas anteriores: `transaction_id`, `appointment_id`, `type` (virtual_advance, physical_attendance_commission, payout_weekly, refund), `amount`, `status`, `timestamp`.

## `professionals` no distingue horario laboral de excepciones

`blocked_slots` solo cubre ausencias puntuales. Falta un campo `schedule` que defina la disponibilidad recurrente base (ej. horario por día de la semana), que es lo que pide explícitamente **RF-2.3** ("asignarles horarios de trabajo"). Sin eso, el sistema no tiene de dónde derivar qué horas ofrecer al cliente; solo sabe qué está bloqueado sobre un horario que nunca se definió.

## El índice de historial de cliente no cubre a quienes reservan solo con correo

El índice `{tenant_id, "client_info.phone", start_time}` deja fuera a los clientes que se identifican únicamente con `email` (RN-3.1 permite "teléfono **o** correo"). Conviene definir los subcampos exactos de `client_info` (`name`, `phone`, `email`, `habeas_data_accepted_at`, `ip`, `user_agent`) e indexar también por `email`, o normalizar ambos en un solo campo de contacto. Si además el cliente tiene cuenta registrada (RF-3.2), conviene un `client_id` de Keycloak para no depender de coincidencias exactas de texto.

## No se define de dónde sale el porcentaje de comisión del `plan`

`tenants.plan` guarda el nombre del plan, pero no hay un lugar (colección `plans` o configuración equivalente) que mapee ese plan a un `commission_rate` concreto, como exige el modelo escalonado de **RN-5.1**. Si esa lógica queda hardcodeada en la Lambda, entra en conflicto con la mantenibilidad que piden RNF-04/RNF-05.

Cuando reincorpores estos cuatro puntos, tráeme la versión actualizada y la reviso contra el SRS completo otra vez.

---

# Pero ósea, dame una versión corregida con los cambios sugeridos en el mismo formato: Aquí tienes esa misma respuesta corregida, con las cinco colecciones completas en vez de tres, y los campos e índices que faltaban.

Colección tenants
Es la entidad raíz: cada negocio registrado en la plataforma.
CampoTipoDescripción
\_id
ObjectId
Identificador interno del documento
tenant_id
String (Indexed, Unique)
Identificador público del negocio, usado por todas las demás colecciones para aislar sus datos
plan
String
Modelo escalonado/freemium
settings.slot_granularity_minutes
Number
Granularidad de la agenda
settings.cancellation_tolerance_hours
Number
Ventana límite para cancelar/reprogramar una cita confirmada sin perder el anticipo
settings.payment_timeout_minutes
Number
Tiempo máximo que una cita permanece en pending_payment antes de liberarse automáticamente. Es un reloj distinto a cancellation_tolerance_hours: uno rige cancelaciones de citas confirmadas, el otro rige la expiración por falta de pago (valor sugerido: 15)
settings.advance_payment_percentage
Number
Porcentaje del anticipo exigido al agendar
settings.preferred_notification_channel
String
Canal preferido de notificación
timezone
String
Zona horaria del negocio
currency
String
Moneda en la que opera el negocio
Regla de mutación crítica: slot_granularity_minutes se bloquea para edición si hay reservas futuras activas, o dispara una migración asíncrona que recalcula time_slots y suspende temporalmente nuevas reservas del tenant mientras corre.
Colección services
Catálogo de servicios de cada negocio. No puede omitirse: la Lambda de catálogo ya la consulta, y RNF-08 exige que un servicio retirado deje de listarse en menos de 1 minuto.
CampoTipoDescripción
\_id
ObjectId
Identificador del servicio
tenant_id
String (Indexed)
Negocio al que pertenece
name
String
Nombre visible
price
Number
Precio vigente
duration_minutes
Number
Duración estándar
active
Boolean (Indexed)
Retirarlo del catálogo no invalida citas ya agendadas bajo sus condiciones previas (RN-2.1)
Índice: { tenant_id: 1, active: 1 }.
Colección professionals
Sin esta colección no hay dónde vivir RN-2.2 (servicios habilitados), RN-2.3/RF-2.4 (bloqueo de horarios) ni RN-2.4 (reasignación al revocar acceso).
CampoTipoDescripción
\_id
ObjectId
Identificador del profesional
tenant_id
String (Indexed)
Negocio al que pertenece
name
String
Nombre del profesional
services_ids
Array\<ObjectId>
Servicios que está habilitado para atender
blocked_slots
Array\<Object>
Fechas/horarios bloqueados por el negocio o por el propio profesional
active
Boolean (Indexed)
Al revocarse (false), sus citas futuras se etiquetan needs_reassignment
keycloak_user_id
String (Indexed)
Referencia al usuario en Keycloak para la orquestación de revocación
Colección appointments
Representa cada cita agendada por un cliente.
CampoTipoDescripción
\_id
ObjectId
Identificador de la cita
tenant_id
String (Indexed)
Relación con tenants.tenant_id (1 tenant → N appointments)
professional_id
ObjectId (Indexed)
Relación con el profesional que atiende
service_id
ObjectId (Indexed)
Referencia estable al servicio real, para agrupar por servicio en analítica (RF-2.5) sin depender de un string embebido
service_snapshot
Object
name, price, duration_minutes — copia congelada del servicio al momento de agendar (RN-2.1)
idempotency_key
String (Indexed)
Previene duplicidad ante reintentos HTTP
payment_reference
String (Indexed)
Identificador de la transacción en la pasarela (PayU/Wompi); ancla para el webhook de confirmación y para la trazabilidad de RNF-19
client_info
Object
Nombre, teléfono/correo, IP, User-Agent, timestamp de Habeas Data
start_time
ISODate (UTC)
Hora de inicio de la cita
created_at
ISODate (UTC)
Timestamp de creación; usado por la Lambda de expiración para calcular la antigüedad de una cita en pending_payment (RNF-21)
status
String
pending_payment, confirmed, completed, no_show, cancelled, expired
Índices:
{ tenant_id: 1, idempotency_key: 1 }, único, con partialFilterExpression: { idempotency_key: { \$exists: true } } (no sparse, porque un sparse compuesto solo excluye documentos cuando faltan todos sus campos, y tenant_id siempre existe).
{ tenant_id: 1, professional_id: 1, start_time: 1 }, para listar la agenda del profesional/dueño sin pasar siempre por time_slots.
{ tenant_id: 1, "client_info.phone": 1, start_time: 1 }, para el historial de citas del cliente (RF-3.4).
Colección time_slots
Tabla de control de concurrencia: cada bloque discreto de tiempo que ocupa una cita.
CampoTipoDescripción
\_id
ObjectId
Identificador del bloque
tenant_id
String
Relación con tenants.tenant_id
professional_id
ObjectId
Relación con el profesional
slot_start
ISODate (UTC)
Inicio del bloque discretizado
appointment_id
ObjectId
Relación con appointments.\_id (1 appointment → N time_slots)
Índice único: { tenant_id: 1, professional_id: 1, slot_start: 1 }. Cualquier inserción simultánea en el mismo bloque produce E11000, delegando el rechazo de concurrencia al motor.
Relaciones entre entidades
tenants (1) ──────< (N) services
tenants (1) ──────< (N) professionals
tenants (1) ──────< (N) appointments
tenants (1) ──────< (N) time_slots
services (1) ─────< (N) appointments [vía service_id, con snapshot congelado]
professionals (1) ─< (N) appointments [vía professional_id]
professionals (1) ─< (N) time_slots [vía professional_id]
appointments (1) ──< (N) time_slots [una cita ocupa varios bloques según su duración]
Todas las relaciones son por referencia (no embebidas), y todas pasan obligatoriamente por tenant_id, que actúa como clave de particionamiento lógico en las cinco colecciones. No hay relaciones cruzadas entre tenants: ninguna consulta puede combinar documentos de dos tenant_id distintos, lo que materializa el aislamiento exigido por la regla de negocio de multi-tenencia.

Aquí tienes la versión corregida en el mismo formato, con las seis colecciones (incluyendo `ledger`), `schedule` en `professionals`, índices adicionales para historial por email y `client_id`, y la tabla de planes para el porcentaje de comisión.

Colección tenants
Es la entidad raíz: cada negocio registrado en la plataforma.
CampoTipoDescripción
\_id
ObjectId
Identificador interno del documento
tenant_id
String (Indexed, Unique)
Identificador público del negocio, usado por todas las demás colecciones para aislar sus datos
plan
String
Modelo escalonado/freemium (clave externa hacia la colección plans)
settings.slot_granularity_minutes
Number
Granularidad de la agenda
settings.cancellation_tolerance_hours
Number
Ventana límite para cancelar/reprogramar una cita confirmada sin perder el anticipo
settings.payment_timeout_minutes
Number
Tiempo máximo que una cita permanece en pending_payment antes de liberarse automáticamente (valor sugerido: 15)
settings.advance_payment_percentage
Number
Porcentaje del anticipo exigido al agendar
settings.preferred_notification_channel
String
Canal preferido de notificación
timezone
String
Zona horaria del negocio
currency
String
Moneda en la que opera el negocio
Regla de mutación crítica: slot_granularity_minutes se bloquea para edición si hay reservas futuras activas, o dispara una migración asíncrona que recalcula time_slots y suspende temporalmente nuevas reservas del tenant mientras corre.

Colección plans
Define los planes freemium y el porcentaje de comisión asociado (RN-5.1), evitando hardcodeo en el código y facilitando cambios sin nuevo despliegue (RNF-04, RNF-05).
CampoTipoDescripción
\_id
ObjectId
Identificador del plan
tenant_id
String (Indexed, Unique)
Negocio al que pertenece el plan (1:1 con tenants)
name
String
Nombre comercial del plan (ej. "Free", "Pro", "Enterprise")
commission_rate
Number
Porcentaje de comisión de ReservaYa sobre cada anticipo (ej. 0.10 = 10%)
active
Boolean
Indica si el plan está vigente para el tenant

Colección services
Catálogo de servicios de cada negocio.
CampoTipoDescripción
\_id
ObjectId
Identificador del servicio
tenant_id
String (Indexed)
Negocio al que pertenece
name
String
Nombre visible
price
Number
Precio vigente
duration_minutes
Number
Duración estándar
active
Boolean (Indexed)
Retirarlo del catálogo no invalida citas ya agendadas bajo sus condiciones previas (RN-2.1)
Índice: { tenant_id: 1, active: 1 }.

Colección professionals
Sin esta colección no hay dónde vivir RN-2.2 (servicios habilitados), RN-2.3/RF-2.4 (bloqueo de horarios) ni RN-2.4 (reasignación al revocar acceso).
CampoTipoDescripción
\_id
ObjectId
Identificador del profesional
tenant_id
String (Indexed)
Negocio al que pertenece
name
String
Nombre del profesional
services_ids
Array\<ObjectId>
Servicios que está habilitado para atender
schedule
Object
Horarios laborales recurrentes por día de la semana (ej. { monday: [{start: "09:00", end: "17:00"}], ... }), base para RF-2.3
blocked_slots
Array\<Object>
Fechas/horarios bloqueados por el negocio o por el propio profesional (excepciones sobre schedule)
active
Boolean (Indexed)
Al revocarse (false), sus citas futuras se etiquetan needs_reassignment
keycloak_user_id
String (Indexed)
Referencia al usuario en Keycloak para la orquestación de revocación

Colección appointments
Representa cada cita agendada por un cliente.
CampoTipoDescripción
\_id
ObjectId
Identificador de la cita
tenant_id
String (Indexed)
Relación con tenants.tenant_id (1 tenant → N appointments)
professional_id
ObjectId (Indexed)
Relación con el profesional que atiende
service_id
ObjectId (Indexed)
Referencia estable al servicio real, para agrupar por servicio en analítica (RF-2.5) sin depender de un string embebido
service_snapshot
Object
name, price, duration_minutes — copia congelada del servicio al momento de agendar (RN-2.1)
idempotency_key
String (Indexed)
Previene duplicidad ante reintentos HTTP
payment_reference
String (Indexed)
Identificador de la transacción en la pasarela (PayU/Wompi); ancla para el webhook de confirmación y para la trazabilidad de RNF-19
client_info
Object
Subcampos: name (String), phone (String, opcional), email (String, opcional), client_id (String, opcional, referencia a Keycloak si el cliente tiene cuenta), habeas_data_accepted_at (ISODate), ip (String), user_agent (String)
start_time
ISODate (UTC)
Hora de inicio de la cita
created_at
ISODate (UTC)
Timestamp de creación; usado por la Lambda de expiración para calcular la antigüedad de una cita en pending_payment (RNF-21)
status
String
pending_payment, confirmed, completed, no_show, cancelled, expired
Índices:
{ tenant_id: 1, idempotency_key: 1 }, único, con partialFilterExpression: { idempotency_key: { \$exists: true } } (no sparse, porque un sparse compuesto solo excluye documentos cuando faltan todos sus campos, y tenant_id siempre existe).
{ tenant_id: 1, professional_id: 1, start_time: 1 }, para listar la agenda del profesional/dueño sin pasar siempre por time_slots.
{ tenant_id: 1, "client_info.phone": 1, start_time: 1 }, para el historial de citas del cliente por teléfono (RF-3.4).
{ tenant_id: 1, "client_info.email": 1, start_time: 1 }, para el historial de citas del cliente por correo (RF-3.4).
{ tenant_id: 1, "client_info.client_id": 1, start_time: 1 }, para el historial de clientes registrados (RF-3.4).

Colección time_slots
Tabla de control de concurrencia: cada bloque discreto de tiempo que ocupa una cita.
CampoTipoDescripción
\_id
ObjectId
Identificador del bloque
tenant_id
String
Relación con tenants.tenant_id
professional_id
ObjectId
Relación con el profesional
slot_start
ISODate (UTC)
Inicio del bloque discretizado
appointment_id
ObjectId
Relación con appointments.\_id (1 appointment → N time_slots)
Índice único: { tenant_id: 1, professional_id: 1, slot_start: 1 }. Cualquier inserción simultánea en el mismo bloque produce E11000, delegando el rechazo de concurrencia al motor.

Colección ledger
Registro inmutable (append-only) de todas las transacciones financieras: comisiones, reembolsos, liquidaciones y ajustes de saldo (RNF-19, RF-4.5, RN-5.1).
CampoTipoDescripción
\_id
ObjectId
Identificador del documento
tenant_id
String (Indexed)
Negocio al que pertenece la transacción
transaction_id
String (Indexed, Unique)
UUID único de la transacción; garantiza trazabilidad auditable
appointment_id
ObjectId (Indexed)
Cita asociada (si aplica)
type
String
Tipo de transacción: virtual_advance, physical_attendance_commission, payout_weekly, refund
amount
Number
Positivo para ingresos/créditos, negativo para comisiones o deudas
currency
String
Moneda de la transacción (COP, USD)
status
String
settled, pending, reversed
timestamp
ISODate (UTC)
Momento exacto del registro (inmutable)
Índices:
{ tenant_id: 1, transaction_id: 1 }, único, para garantizar idempotencia en asientos contables.
{ tenant_id: 1, appointment_id: 1 }, para consultar el historial financiero de una cita específica.

Relaciones entre entidades
tenants (1) ──────< (N) plans [1:1, un plan por tenant]
tenants (1) ──────< (N) services
tenants (1) ──────< (N) professionals
tenants (1) ──────< (N) appointments
tenants (1) ──────< (N) time_slots
tenants (1) ──────< (N) ledger
services (1) ─────< (N) appointments [vía service_id, con snapshot congelado]
professionals (1) ─< (N) appointments [vía professional_id]
professionals (1) ─< (N) time_slots [vía professional_id]
appointments (1) ──< (N) time_slots [una cita ocupa varios bloques según su duración]
appointments (1) ──< (N) ledger [una cita puede generar múltiples asientos: anticipo, comisión, reembolso]
Todas las relaciones son por referencia (no embebidas), y todas pasan obligatoriamente por tenant_id, que actúa como clave de particionamiento lógico en las seis colecciones. No hay relaciones cruzadas entre tenants: ninguna consulta puede combinar documentos de dos tenant_id distintos, lo que materializa el aislamiento exigido por la regla de negocio de multi-tenencia.

---

# Revisa: Revisado. El planteamiento está bien encaminado y ya incorpora las correcciones clave que venimos discutiendo, pero hay tres inconsistencias que hay que ajustar antes de darlo por cerrado: una contradicción en la cardinalidad de plans, un índice innecesario en ledger, y una omisión de trazabilidad que el propio diseño financiero necesita.

1. Cardinalidad de plans: 1:1 con tenants, no 1:N
En la tabla de plans declaras tenant_id: String (Indexed, Unique) y luego en las relaciones escribes tenants (1) ──────< (N) plans [1:1, un plan por tenant]. La notación es contradictoria: si hay un único plan por tenant, no puede ser (N). Lo correcto es:
tenants (1) ────── (1) plans
O, si en algún momento quisieras permitir historial de planes (un tenant cambia de plan y quieres auditar cuál tuvo en cada época), entonces sí sería 1:N, pero en ese caso tenant_id no podría ser único en plans y necesitarías un campo effective_from / effective_to para versionar. Con el diseño actual (1 plan vigente por tenant), déjalo como 1:1 y corrige la notación.
2. ledger.transaction_id: el índice único ya basta, no hace falta componerlo con tenant_id
En ledger defines transaction_id como "UUID único de la transacción" y luego creas un índice compuesto { tenant_id: 1, transaction_id: 1 } único. Si transaction_id es realmente un UUID global (v4), ese compuesto es redundante: la unicidad ya está garantizada por el UUID en sí, y el índice compuesto solo añade overhead sin beneficio real. Lo coherente con RNF-19 (trazabilidad con identificador único) es:
transaction_id: String (Indexed, Unique) — índice simple, único.
Si quieres optimizar consultas por tenant, añade un segundo índice { tenant_id: 1, timestamp: 1 } para el balance por negocio, pero no compongas la unicidad con tenant_id.
2. Falta commission_rate_snapshot en appointments para la trazabilidad financiera
El ledger asienta comisiones según el plan vigente al momento de la reserva, pero si un negocio cambia de plan mañana, no hay forma de saber retrospectivamente qué commission_rate se aplicó a una cita pasada. service_snapshot congela las condiciones del servicio, pero no las condiciones financieras de la plataforma. Para cumplir el espíritu de RN-5.1 y RNF-19 (auditoría de cada transacción), appointments debería incluir también:
commission_rate_snapshot: Number — el porcentaje de comisión de ReservaYa vigente al agendar (copiado desde plans.commission_rate en el momento de la reserva).
Sin este campo, el ledger puede reconstruir la comisión actual, pero no la que efectivamente se aplicó si el plan cambió después.
Ajustes menores de consistencia
En client_info, ya que introduces client_id como referencia a Keycloak, vale la pena explicitar que es opcional solo para clientes autenticados, y que para invitados se deja null o ausente. Eso evita que alguien intente hacer join obligatorio entre appointments y una colección inexistente de clientes.
En ledger.type, el valor physical_attendance_commission es correcto si el modelo contempla pagos en efectivo en el punto de servicio; si esa fase está fuera del MVP, puedes dejarlo como "reservado para fases futuras" para no confundir al implementador.
Relaciones corregidas
Con los ajustes anteriores, las relaciones quedan así:
tenants (1) ────── (1) plans
tenants (1) ──────< (N) services
tenants (1) ──────< (N) professionals
tenants (1) ──────< (N) appointments
tenants (1) ──────< (N) time_slots
tenants (1) ──────< (N) ledger
services (1) ─────< (N) appointments
professionals (1) ─< (N) appointments
professionals (1) ─< (N) time_slots
appointments (1) ──< (N) time_slots
appointments (1) ──< (N) ledger
Con esas tres correcciones (cardinalidad de plans, índice de transaction_id en ledger, y commission_rate_snapshot en appointments), el modelo queda internamente consistente y alineado con las reglas de negocio y requisitos no funcionales del SRS.

Este texto es un análisis de correcciones, no un modelo de datos listo para usar. Ya validé los tres puntos que plantea y son correctos: la cardinalidad de `plans` debe ser 1:1 (no 1:N), el índice único de `ledger.transaction_id` debe ser simple (no compuesto con `tenant_id`), y `appointments` necesita `commission_rate_snapshot` para auditoría financiera si el plan cambia después. Con esas tres correcciones aplicadas al modelo de seis colecciones que te entregué antes, el esquema queda cerrado y alineado con el SRS.

¿Quieres que te reescriba el documento completo de las seis colecciones ya con esos tres ajustes integrados (cardinalidad corregida, índice simple en `transaction_id`, y `commission_rate_snapshot` en `appointments`), manteniendo exactamente el mismo formato de tablas y relaciones?

---

# Modelo de datos corregido: ReservaYa

La arquitectura debe conservar las tecnologías seleccionadas: Angular, Node.js en AWS Lambda, MongoDB Atlas, Keycloak, Amazon SQS, Groq, WhatsApp Business API, Resend y Cloudflare R2. El modelo siguiente corresponde al núcleo de datos del MVP y mantiene preparadas las funciones financieras futuras, sin implementar todavía liquidaciones bancarias ni suspensión por saldo negativo.

> Nota: en MongoDB no existe un modelo entidad-relación con claves foráneas formales. La siguiente estructura es un **modelo lógico documental** con referencias entre colecciones. Todas las consultas deben incluir `tenant_id`.

## 1. Colección `tenants`

Representa cada negocio registrado en ReservaYa y funciona como raíz lógica del aislamiento multi-tenant.


| Campo | Tipo | Descripción |
| :-- | :-- | :-- |
| `_id` | `ObjectId` | Identificador interno de MongoDB. |
| `tenant_id` | `String` | Identificador público único del negocio. |
| `name` | `String` | Nombre comercial del negocio. |
| `plan_id` | `ObjectId` | Referencia al plan vigente en `plans`. |
| `timezone` | `String` | Zona horaria IANA, por ejemplo `America/Bogota`. |
| `currency` | `String` | Moneda activa, por ejemplo `COP` o `USD`. |
| `settings` | `Object` | Configuración operativa del negocio. |
| `settings.slot_granularity_minutes` | `Number` | Tamaño del bloque de agenda, por ejemplo 15 minutos. |
| `settings.cancellation_tolerance_hours` | `Number` | Anticipación mínima para cancelar o reprogramar. |
| `settings.payment_timeout_minutes` | `Number` | Tiempo máximo de una cita en `pending_payment`. |
| `settings.advance_payment_percentage` | `Number` | Porcentaje de anticipo exigido. |
| `settings.preferred_notification_channel` | `String` | Canal preferido: `whatsapp`, `email` o `sms`. |
| `booking_status` | `String` | Estado operativo del tenant: `active`, `suspended` o `migration`. |
| `created_at` | `ISODate` | Fecha de creación. |
| `updated_at` | `ISODate` | Fecha de última modificación. |

### Índices

```javascript
db.tenants.createIndex(
  { tenant_id: 1 },
  { unique: true }
);
```


### Regla crítica

`slot_granularity_minutes` no debe modificarse libremente cuando existan reservas futuras. El cambio debe bloquear nuevas reservas, recalcular los `time_slots` dentro de una operación controlada y reactivar el tenant únicamente después de verificar la consistencia.

Mientras `booking_status` sea `migration`, la API debe rechazar nuevas reservas con `503` o una respuesta equivalente de servicio temporalmente no disponible.

______________________________________________________________________

## 2. Colección `plans`

Define los planes comerciales y las comisiones aplicables. Se mantiene separada para evitar que los porcentajes queden codificados directamente en las Lambdas.


| Campo | Tipo | Descripción |
| :-- | :-- | :-- |
| `_id` | `ObjectId` | Identificador del plan. |
| `name` | `String` | Nombre del plan, por ejemplo `Free` o `Pro`. |
| `commission_rate` | `Decimal128` | Comisión de ReservaYa. Ejemplo: `0.10` equivale al 10%. |
| `active` | `Boolean` | Indica si el plan puede asignarse. |
| `created_at` | `ISODate` | Fecha de creación. |
| `updated_at` | `ISODate` | Fecha de actualización. |

### Índices

```javascript
db.plans.createIndex(
  { name: 1 },
  { unique: true }
);
```


### Relación

La relación recomendada es:

```text
plans (1) ──────< (N) tenants
```

Esto corrige una ambigüedad importante: varios negocios pueden utilizar el mismo plan. Por tanto, `plans` no debe contener `tenant_id`, y `tenants.plan_id` debe referenciar el plan vigente.

Si se necesitara conservar el historial de planes de cada negocio, se debe crear una colección separada como `tenant_plan_history`, con `effective_from` y `effective_to`. No conviene convertir `plans` directamente en una relación 1:1.

______________________________________________________________________

## 3. Colección `services`

Contiene el catálogo de servicios ofrecidos por cada negocio.


| Campo | Tipo | Descripción |
| :-- | :-- | :-- |
| `_id` | `ObjectId` | Identificador del servicio. |
| `tenant_id` | `String` | Negocio propietario. |
| `name` | `String` | Nombre visible del servicio. |
| `description` | `String` | Descripción opcional. |
| `price` | `Decimal128` | Precio vigente en la moneda del tenant. |
| `duration_minutes` | `Number` | Duración estándar del servicio. |
| `active` | `Boolean` | Indica si aparece para nuevas reservas. |
| `created_at` | `ISODate` | Fecha de creación. |
| `updated_at` | `ISODate` | Fecha de actualización. |

### Índices

```javascript
db.services.createIndex(
  { tenant_id: 1, active: 1 }
);

db.services.createIndex(
  { tenant_id: 1, name: 1 }
);
```


### Reglas

Un servicio desactivado no puede seleccionarse para nuevas reservas, pero no modifica las citas existentes. Al crear una cita se debe verificar que:

- El servicio pertenece al mismo `tenant_id`.
- El servicio está activo.
- El profesional puede prestar ese servicio.
- El precio y la duración se copian a `service_snapshot`.

Para dinero, `Decimal128` es preferible a `Number`, porque evita errores de precisión propios de los números de punto flotante.

______________________________________________________________________

## 4. Colección `professionals`

Representa los recursos que atienden las citas.


| Campo | Tipo | Descripción |
| :-- | :-- | :-- |
| `_id` | `ObjectId` | Identificador del profesional. |
| `tenant_id` | `String` | Negocio al que pertenece. |
| `name` | `String` | Nombre del profesional. |
| `services_ids` | `Array<ObjectId>` | Servicios que puede prestar. |
| `schedule` | `Object` | Horario laboral recurrente. |
| `blocked_slots` | `Array<Object>` | Bloqueos o excepciones puntuales. |
| `active` | `Boolean` | Indica si puede recibir nuevas citas. |
| `keycloak_user_id` | `String` | Identificador del usuario en Keycloak. |
| `created_at` | `ISODate` | Fecha de creación. |
| `updated_at` | `ISODate` | Fecha de actualización. |

### Estructura sugerida para `schedule`

```javascript
{
  monday: [
    { start: "09:00", end: "13:00" },
    { start: "14:00", end: "18:00" }
  ],
  tuesday: [
    { start: "09:00", end: "13:00" }
  ]
}
```

Los horarios se interpretan en la zona horaria del tenant y se convierten a UTC para calcular disponibilidad.

### Estructura sugerida para `blocked_slots`

```javascript
{
  start_time: ISODate,
  end_time: ISODate,
  reason: "Vacaciones"
}
```


### Índices

```javascript
db.professionals.createIndex(
  { tenant_id: 1, active: 1 }
);

db.professionals.createIndex(
  { tenant_id: 1, keycloak_user_id: 1 },
  { unique: true }
);
```


### Reglas

`blocked_slots` no reemplaza a `schedule`: el primero contiene excepciones y el segundo define la disponibilidad recurrente.

Al desactivar un profesional, sus citas futuras no deben quedar simplemente en `needs_reassignment` de forma indefinida. La operación debe terminar en uno de estos resultados:

- Reasignación a otro profesional compatible.
- Cancelación y notificación al cliente.

Mientras una cita esté `needs_reassignment`, no debería considerarse una cita operativa confirmada.

______________________________________________________________________

## 5. Colección `appointments`

Representa las reservas realizadas desde el portal web o WhatsApp.


| Campo | Tipo | Descripción |
| :-- | :-- | :-- |
| `_id` | `ObjectId` | Identificador de la cita. |
| `tenant_id` | `String` | Negocio propietario. |
| `professional_id` | `ObjectId` | Profesional asignado. |
| `service_id` | `ObjectId` | Servicio original para analítica. |
| `service_snapshot` | `Object` | Copia histórica del servicio al reservar. |
| `service_snapshot.name` | `String` | Nombre vigente al reservar. |
| `service_snapshot.price` | `Decimal128` | Precio vigente al reservar. |
| `service_snapshot.duration_minutes` | `Number` | Duración vigente al reservar. |
| `commission_rate_snapshot` | `Decimal128` | Comisión vigente al momento de la reserva. |
| `plan_id_snapshot` | `ObjectId` | Plan que originó la comisión aplicada. |
| `idempotency_key` | `String` | Evita reservas duplicadas por reintentos. |
| `source` | `String` | Origen: `web`, `whatsapp` o `admin`. |
| `payment_reference` | `String` | Referencia de la pasarela de pagos. |
| `client_info` | `Object` | Datos mínimos del cliente y consentimiento. |
| `client_info.client_id` | `String` | Opcional; referencia a Keycloak para clientes autenticados. |
| `client_info.name` | `String` | Nombre del cliente. |
| `client_info.phone` | `String` | Teléfono, opcional si se proporciona correo. |
| `client_info.email` | `String` | Correo, opcional si se proporciona teléfono. |
| `client_info.habeas_data_accepted_at` | `ISODate` | Momento del consentimiento explícito. |
| `client_info.ip` | `String` | IP capturada según la política de privacidad. |
| `client_info.user_agent` | `String` | Agente del cliente. |
| `start_time` | `ISODate` | Inicio de la cita en UTC. |
| `end_time` | `ISODate` | Fin calculado en UTC. |
| `created_at` | `ISODate` | Momento de creación. |
| `updated_at` | `ISODate` | Momento de actualización. |
| `status` | `String` | Estado actual de la cita. |
| `payment_status` | `String` | Estado independiente del pago. |
| `needs_reassignment` | `Boolean` | Indica si requiere reasignación. |

### Estados de cita

```text
pending_payment
confirmed
completed
no_show
cancelled
expired
needs_reassignment
```

No conviene depender únicamente de `status` para representar también el pago. Una cita puede estar `confirmed` con el pago aprobado, pero el sistema igualmente necesita distinguir estados como `approved`, `rejected`, `refunded` o `partially_refunded`.

### Estados de pago

```text
pending
approved
rejected
refunded
partially_refunded
```


### Índices

```javascript
db.appointments.createIndex(
  { tenant_id: 1, idempotency_key: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotency_key: { $exists: true }
    }
  }
);
```

Este índice evita duplicados por tenant y permite que las citas antiguas sin clave de idempotencia no colisionen.

```javascript
db.appointments.createIndex(
  { tenant_id: 1, professional_id: 1, start_time: 1 }
);
```

Sirve para consultar la agenda del profesional.

```javascript
db.appointments.createIndex(
  { tenant_id: 1, "client_info.phone": 1, start_time: 1 }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.email": 1, start_time: 1 }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.client_id": 1, start_time: 1 }
);
```

```javascript
db.appointments.createIndex(
  { tenant_id: 1, payment_reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      payment_reference: { $exists: true }
    }
  }
);
```

La unicidad de `payment_reference` evita procesar como pagos distintos dos notificaciones repetidas de la misma transacción.

### Reglas de creación

El backend debe recibir y validar `tenant_id` desde el contexto autorizado o desde una ruta pública previamente resuelta. No debe aceptar que un usuario autenticado cambie arbitrariamente el tenant enviado en el cuerpo de la petición.

También debe validar en el servidor:

- Existencia del tenant.
- Estado `booking_status: active`.
- Existencia y activación del servicio.
- Existencia y activación del profesional.
- Coincidencia entre `service_id`, `tenant_id` y `services_ids`.
- Horario laboral.
- Ausencia de bloqueos.
- Alineación al grid.
- Consentimiento de Habeas Data.
- Existencia de teléfono o correo.
- Porcentaje de anticipo y comisión vigentes.

______________________________________________________________________

## 6. Colección `time_slots`

Materializa los bloques ocupados y constituye la restricción efectiva contra reservas concurrentes.


| Campo | Tipo | Descripción |
| :-- | :-- | :-- |
| `_id` | `ObjectId` | Identificador del bloque. |
| `tenant_id` | `String` | Negocio propietario. |
| `professional_id` | `ObjectId` | Profesional que atiende. |
| `slot_start` | `ISODate` | Inicio del bloque en UTC. |
| `appointment_id` | `ObjectId` | Cita que ocupa el bloque. |
| `created_at` | `ISODate` | Fecha de creación del bloqueo. |

### Índice único

```javascript
db.time_slots.createIndex(
  {
    tenant_id: 1,
    professional_id: 1,
    slot_start: 1
  },
  { unique: true }
);
```

La reserva debe crear la cita y todos sus `time_slots` dentro de una única transacción. Si dos solicitudes compiten por un mismo bloque, una de ellas fallará por una violación de unicidad, normalmente `E11000`. La transacción debe revertir también la cita preliminar creada por la solicitud perdedora.

### Regla importante sobre la duración

El backend debe verificar que:

```text
duration_minutes > 0
duration_minutes % slot_granularity_minutes = 0
```

Si se permiten duraciones que no sean múltiplos de la granularidad, la discretización puede reservar más o menos tiempo del real. Para el MVP es más seguro exigir que todas las duraciones sean múltiplos del grid.

______________________________________________________________________

## 7. Colección `ledger`

Registra los movimientos financieros como eventos inmutables. No debe actualizarse ni eliminarse desde la aplicación.


| Campo | Tipo | Descripción |
| :-- | :-- | :-- |
| `_id` | `ObjectId` | Identificador interno. |
| `tenant_id` | `String` | Negocio al que pertenece el movimiento. |
| `transaction_id` | `String` | UUID único global de la transacción. |
| `appointment_id` | `ObjectId` | Cita asociada, si aplica. |
| `payment_reference` | `String` | Referencia de la pasarela, si aplica. |
| `type` | `String` | Tipo de movimiento. |
| `amount` | `Decimal128` | Valor del movimiento. |
| `currency` | `String` | Moneda del movimiento. |
| `commission_rate_snapshot` | `Decimal128` | Comisión aplicada, si corresponde. |
| `status` | `String` | Estado contable del movimiento. |
| `idempotency_key` | `String` | Evita duplicar un asiento por reintentos. |
| `metadata` | `Object` | Datos técnicos del proveedor o causa del movimiento. |
| `timestamp` | `ISODate` | Fecha del asiento en UTC. |

### Tipos de movimiento

Para el MVP:

```text
payment_approved
payment_rejected
platform_commission
refund
```

Reservados para fases futuras:

```text
physical_attendance_commission
payout_weekly
balance_adjustment
```


### Índices

```javascript
db.ledger.createIndex(
  { transaction_id: 1 },
  { unique: true }
);
```

Como `transaction_id` se define como UUID global, el índice único simple es suficiente. No debe componerse con `tenant_id` si la intención es que el identificador sea globalmente único.

```javascript
db.ledger.createIndex(
  { tenant_id: 1, timestamp: 1 }
);

db.ledger.createIndex(
  { tenant_id: 1, appointment_id: 1 }
);
```

```javascript
db.ledger.createIndex(
  { tenant_id: 1, idempotency_key: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotency_key: { $exists: true }
    }
  }
);
```


### Inmutabilidad

La inmutabilidad no debe depender solo de una regla de programación. El usuario de base de datos usado por las Lambdas financieras debe tener permisos de inserción y consulta, pero no de actualización ni eliminación sobre `ledger`.

Si un asiento necesita corregirse, se agrega otro asiento compensatorio. No se modifica el registro original.

______________________________________________________________________

## 8. Colección `whatsapp_conversations`

El SRS exige registrar el 100% de las conversaciones de reserva por WhatsApp mediante un identificador trazable (RNF-23). Por esa razón, el diseño necesita esta colección adicional. No es suficiente con guardar únicamente `source: "whatsapp"` en `appointments`.


| Campo | Tipo | Descripción |
| :-- | :-- | :-- |
| `_id` | `ObjectId` | Identificador interno. |
| `conversation_id` | `String` | Identificador único de la conversación. |
| `tenant_id` | `String` | Tenant identificado por el número de WhatsApp. |
| `phone` | `String` | Número del cliente. |
| `whatsapp_message_id` | `String` | Identificador del mensaje de Meta. |
| `intent` | `String` | Intención detectada por Groq. |
| `payload` | `Object` | Mensaje y datos estructurados necesarios. |
| `appointment_id` | `ObjectId` | Cita relacionada, si fue creada. |
| `status` | `String` | Estado de la conversación. |
| `created_at` | `ISODate` | Fecha de recepción. |
| `updated_at` | `ISODate` | Última actualización. |

### Índices

```javascript
db.whatsapp_conversations.createIndex(
  { conversation_id: 1 },
  { unique: true }
);

db.whatsapp_conversations.createIndex(
  { tenant_id: 1, phone: 1, created_at: -1 }
);

db.whatsapp_conversations.createIndex(
  { whatsapp_message_id: 1 },
  { unique: true }
);
```

El mensaje se debe guardar de forma segura, aplicando minimización de datos y evitando conservar contenido sensible innecesario.

______________________________________________________________________

## 9. Colección `notifications`

Aunque puede implementarse inicialmente con una cola y logs, una colección de notificaciones facilita cumplir los requisitos de envío, reintento y trazabilidad.


| Campo | Tipo | Descripción |
| :-- | :-- | :-- |
| `_id` | `ObjectId` | Identificador de la notificación. |
| `tenant_id` | `String` | Tenant destinatario. |
| `appointment_id` | `ObjectId` | Cita relacionada. |
| `channel` | `String` | `whatsapp`, `email` o `sms`. |
| `type` | `String` | `confirmation`, `reminder` o `cancellation`. |
| `status` | `String` | `pending`, `sent`, `failed` o `fallback_sent`. |
| `provider_message_id` | `String` | Identificador devuelto por el proveedor. |
| `attempts` | `Number` | Número de intentos. |
| `last_error` | `String` | Último error registrado. |
| `created_at` | `ISODate` | Fecha de creación. |
| `sent_at` | `ISODate` | Fecha de entrega o envío. |

### Índices

```javascript
db.notifications.createIndex(
  { tenant_id: 1, appointment_id: 1, type: 1 }
);

db.notifications.createIndex(
  { status: 1, created_at: 1 }
);
```

Amazon SQS debe gestionar el procesamiento asíncrono, pero la colección permite evitar notificaciones duplicadas y demostrar cuándo se intentó cada envío.

______________________________________________________________________

## 10. Relaciones

Las relaciones lógicas principales quedan así:

```text
plans (1) ──────< (N) tenants

tenants (1) ────< (N) services

tenants (1) ────< (N) professionals

tenants (1) ────< (N) appointments

tenants (1) ────< (N) time_slots

tenants (1) ────< (N) ledger

tenants (1) ────< (N) whatsapp_conversations

tenants (1) ────< (N) notifications

professionals (1) ────< (N) appointments

professionals (1) ────< (N) time_slots

services (1) ───────< (N) appointments

appointments (1) ──< (N) time_slots

appointments (1) ──< (N) ledger

appointments (1) ──< (N) notifications

whatsapp_conversations (1) ────< (N) appointments
```

`professionals.services_ids` representa una relación lógica de muchos a muchos entre profesionales y servicios:

```text
professionals (N) >────< (N) services
```

En MongoDB no existe una clave foránea automática. Por tanto, la Lambda debe validar que todos los identificadores relacionados pertenezcan al mismo `tenant_id`. No basta con filtrar únicamente `professional_id` o `service_id`.

## 11. Flujo correcto de una reserva

1. El cliente selecciona tenant, servicio, profesional y horario.
2. El backend resuelve el `tenant_id` de forma confiable y obtiene la configuración desde MongoDB.
3. El backend consulta el servicio y el profesional, verificando que ambos pertenecen al mismo tenant.
4. El backend valida datos del cliente, consentimiento, horario laboral, bloqueos y alineación al grid.
5. El backend obtiene el plan y guarda `commission_rate_snapshot`.
6. Dentro de una transacción, crea la cita en `pending_payment` e inserta todos los `time_slots`.
7. Si se produce `E11000`, revierte la transacción y responde `409 Conflict`.
8. El backend crea una orden de pago usando `payment_reference` o una referencia interna idempotente.
9. El webhook de la pasarela se valida mediante firma, referencia y monto.
10. Si el pago es aprobado, otra transacción cambia la cita a `confirmed` y crea los asientos correspondientes en `ledger`.
11. La notificación se envía por WhatsApp; si falla, se crea o procesa el envío por el canal de respaldo.
12. Si el pago vence, una Lambda programada marca la cita como `expired` y elimina los `time_slots` dentro de una transacción, conservando la cita para auditoría.

## 12. Correcciones al planteamiento original

El modelo original ya estaba bien encaminado, pero estas correcciones son importantes:

- `plans` no debe tener una relación 1:1 con `tenants`; un plan puede ser usado por varios negocios. La relación correcta es `plans 1:N tenants`.
- `ledger.transaction_id` debe tener un índice único simple si se define como UUID global.
- `appointments` debe conservar `commission_rate_snapshot` y `plan_id_snapshot`.
- `appointments` debe incluir `end_time`, porque se necesita para calcular, verificar y mostrar la duración real.
- `professionals` debe incluir `schedule`, no solo `blocked_slots`.
- `created_at` y `payment_reference` son necesarios para expiración y conciliación de pagos.
- La idempotencia debe ser única por tenant mediante un índice parcial.
- El índice de `payment_reference` debe ser único y parcial para evitar procesar dos veces el mismo pago.
- El Ledger debe protegerse mediante permisos de base de datos, no únicamente mediante disciplina de aplicación.
- RNF-23 exige una colección o mecanismo persistente para registrar las conversaciones de WhatsApp.
- El estado de la cita y el estado del pago deben separarse.
- Los montos monetarios deben manejarse con `Decimal128` o una representación equivalente de unidades menores, no con números flotantes.
- La liquidación bancaria y el saldo negativo deben permanecer fuera del MVP, aunque `ledger` quede preparado para esas fases futuras.

Con esta estructura, el modelo queda alineado con el SRS proporcionado, especialmente con RN-1.1, RN-1.2, RN-2.1 a RN-2.5, RN-3.1 a RN-3.4, RN-4.1 a RN-4.3, RN-5.1 a RN-5.3 y RNF-02, RNF-03, RNF-08, RNF-13, RNF-19, RNF-21 y RNF-23.[^14_1]

<span style="display:none">[^14_2][^14_3]</span>

<div align="center">⁂</div>

[^14_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf

[^14_2]: Grupo-3.-Aterrizaje-Idea-Negocio.docx.pdf

[^14_3]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf


---

# Hola, ¿crees que estas correcciones son necesarias?

Sí, absolutamente todas estas correcciones son necesarias y críticamente defensibles. Lejos de ser meros caprichos de diseño, resuelven fallas estructurales silenciosas que habrían roto la aplicación en producción, corrompido datos financieros o incumplido los requisitos no funcionales del SRS.

A continuación, analizo y justifico por qué cada ajuste propuesto en el modelo es indispensable:

1. La relación plans (1) ──< (N) tenants
Por qué era un error antes: Si el plan (ej. "Pro" o "Free") estuviera acoplado de forma rígida dentro del documento de cada tenant o viceversa sin una colección normalizada, cualquier cambio en las comisiones o características del plan obligaría a modificar masivamente múltiples documentos o rompería la consistencia global.
Por qué la corrección es obligatoria: Permite centralizar la lógica comercial. Además, guardar los snapshots(commission_rate_snapshot y plan_id_snapshot) en la colección appointments garantiza inmutabilidad histórica: si el negocio cambia de plan el próximo mes, las citas pasadas no pueden recalcular retroactivamente sus comisiones, cumpliendo con la regla de negocio RN-5.1.
2. Uso de Decimal128 en lugar de flotantes nativos (Number)
Por qué era un riesgo: JavaScript y Node.js manejan por defecto números de punto flotante de doble precisión (estándar IEEE 754), lo que genera imprecisiones matemáticas clásicas (por ejemplo, que $0.1 + 0.2 \neq 0.3$).
Por qué la corrección es obligatoria: En un sistema que recauda dinero, calcula anticipos y retiene comisiones automáticas (RF-4.5), un error de redondeo de centavos acumulado a escala multitenant destruye la contabilidad del libro mayor (ledger). Decimal128 asegura precisión contable exacta a nivel de motor de base de datos.
3. Separación de status (Cita) y payment_status (Pago)
Por qué era un riesgo: Intentar representar el estado del flujo de pagos y el estado operativo de la cita en un único campo (status) crea una máquina de estados caótica.
Por qué la corrección es obligatoria: Una cita puede estar operativamente confirmed mientras su pasarela de pagos experimenta una demora, un reembolso parcial (partially_refunded) o un rechazo posterior. Separarlos desacopla el ciclo de vida financiero del ciclo de vida físico de la agenda.
4. Índices Únicos Parciales (partialFilterExpression)
Por qué era un riesgo: En MongoDB, si creas un índice único sobre un campo como idempotency_key o payment_reference, el motor considera que null o la ausencia del campo es un valor único. Esto significa que la segunda cita que aún no ha pagado (y por ende no tiene payment_reference) chocaría con la primera y lanzaría un error de clave duplicada (E11000).
Por qué la corrección es obligatoria: El uso de partialFilterExpression: { payment_reference: { \$exists: true } }restringe la unicidad exclusivamente a los documentos que sí poseen el valor, permitiendo que miles de citas pendientes convivan sin colisionar.
5. La colección time_slots con transacciones y validación de grid
Por qué era el punto más crítico: Como se discutió en iteraciones anteriores, el aislamiento por snapshot de MongoDB permite que dos transacciones concurrentes lean un estado limpio e inserten citas traslapadas sin enterarse mutuamente.
Por qué la corrección es obligatoria: Al forzar la discretización en bloques físicos dentro de time_slots respaldados por un índice único compuesto ({ tenant_id: 1, professional_id: 1, slot_start: 1 }), cualquier intento de doble reserva compite por el mismo documento físico. El motor WiredTiger abortará instantáneamente la segunda inserción con un error de conflicto (E11000), garantizando de forma matemática el cumplimiento de RNF-02.
Veredicto final
Este modelo de datos está técnicamente blindado. Resuelve la concurrencia extrema, aísla correctamente los tenants, protege la contabilidad financiera y cumple con los requerimientos de auditoría y trazabilidad exigidos por el estándar académico.

Necesito que me refutes, no que simplemente me valides

No. El texto está bien argumentado en algunos puntos, pero el veredicto de que el modelo está “técnicamente blindado” es exagerado. Confunde decisiones recomendables con requisitos obligatorios y atribuye garantías que el diseño todavía no demuestra.

## 1. `plans` no es una corrección obligatoria

La relación `plans (1) ──< (N) tenants` es una buena normalización si varios tenants comparten los mismos planes y tarifas. Pero no era indispensable crear una colección `plans` para cumplir el SRS. También habría sido válido conservar una configuración global o una tarifa versionada en otra estructura.

Lo que sí es necesario es que la comisión aplicable esté definida de forma inequívoca y que la reserva conserve el valor aplicado. Por tanto, `plan_id_snapshot` y `commission_rate_snapshot` son decisiones defendibles, pero decir que la colección `plans` es obligatoria es demasiado categórico.

Además, guardar solo `commission_rate_snapshot` puede ser insuficiente si la comisión tiene una parte fija, límites, impuestos o tarifas variables. Una representación más completa sería:

```text
commission_snapshot:
  plan_id
  rate
  fixed_fee
  calculation_version
```


## 2. `Decimal128` no garantiza por sí solo contabilidad correcta

El texto afirma que `Decimal128` “asegura precisión contable exacta”. Esto es incompleto. `Decimal128` evita muchos errores de representación decimal dentro de MongoDB, pero no define cómo redondear, dividir, calcular porcentajes ni resolver diferencias de centavos.

El problema no desaparece si Node.js convierte el valor a `Number` antes de operar. En ese caso, la aplicación puede volver a introducir errores de punto flotante. Las operaciones monetarias deben ejecutarse con una biblioteca decimal compatible, con enteros en unidades menores o con reglas explícitas de redondeo.

También deben definirse:

- Número de decimales por moneda.
- Modo de redondeo.
- Momento exacto en que se redondea.
- Tratamiento de impuestos y tarifas de la pasarela.
- Si `amount` representa dinero del cliente, comisión, saldo del negocio o movimiento contable.

`Decimal128` es recomendable, pero no basta para afirmar que el Ledger es contablemente correcto.[^15_1]

## 3. Separar `status` y `payment_status` es correcto, pero el ejemplo es defectuoso

La afirmación de que una cita puede estar `confirmed` mientras el pago está pendiente contradice el propio SRS. RF-4.4 y RN-5.2 establecen que una cita no se considera confirmada hasta que el anticipo sea aprobado.[^15_2]

La separación sigue siendo útil, pero por otro motivo: permite representar estados independientes sin permitir combinaciones inválidas. Por ejemplo:

```text
appointment_status: pending_payment
payment_status: pending
```

Después de aprobación:

```text
appointment_status: confirmed
payment_status: approved
```

Una cita `confirmed` con `payment_status: pending` debería ser rechazada por una validación de dominio, salvo que se documente una excepción muy específica, como una confirmación manual autorizada.

También falta una máquina de estados para impedir transiciones inválidas, como:

```text
completed → pending_payment
cancelled → confirmed
expired → confirmed
```


## 4. La explicación sobre índices parciales es parcialmente incorrecta

El texto afirma que un índice único considera `null` o ausencia como un único valor y que, por eso, varias citas sin `payment_reference` chocarían. Eso es correcto para un índice único no parcial en determinados casos, pero la explicación mezcla `payment_reference` con `idempotency_key`.

La clave de idempotencia debería existir en todas las solicitudes de reserva. Si es obligatoria, no necesita ser un campo opcional ni un índice parcial: puede utilizarse un índice único compuesto:

```javascript
db.appointments.createIndex(
  { tenant_id: 1, idempotency_key: 1 },
  { unique: true }
);
```

El índice parcial solo es necesario si realmente habrá documentos sin `idempotency_key`, por ejemplo citas creadas por migraciones antiguas o procesos administrativos. No debe presentarse como obligatorio sin definir si el campo es requerido.

Para `payment_reference`, sí tiene sentido un índice único parcial, porque la referencia suele aparecer después de crear la cita:

```javascript
db.appointments.createIndex(
  { tenant_id: 1, payment_reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      payment_reference: { $type: "string" }
    }
  }
);
```

La documentación de MongoDB confirma que la unicidad de un índice parcial solo se aplica a los documentos que cumplen el filtro.[^15_3][^15_4][^15_5]

## 5. `time_slots` no garantiza por sí solo el 100% de RNF-02

El modelo de slots mejora mucho la concurrencia, pero la frase “garantizando de forma matemática el cumplimiento” es demasiado fuerte.

La garantía solo es válida si se cumplen simultáneamente estas condiciones:

- Todas las entradas usan la misma granularidad confiable del tenant.
- Todos los horarios se normalizan al mismo origen temporal.
- Todas las duraciones se convierten en los mismos bloques.
- Ningún flujo crea citas sin insertar slots.
- Los bloqueos administrativos también ocupan `time_slots` o utilizan una restricción equivalente.
- Las reservas siempre insertan slots dentro de una transacción.
- La aplicación maneja correctamente `E11000`, `WriteConflict` y errores transitorios.
- La migración de granularidad impide reservas durante todo el proceso.
- No existe otro proceso que modifique `appointments` y `time_slots` por separado.

Además, usar `slot_granularity_minutes` diferente por tenant no es un problema si cada tenant mantiene su propio grid y las solicitudes se validan contra él. El problema surge cuando se mezclan grids dentro del mismo tenant o cuando se cambia la granularidad sin migrar todos los datos futuros.

La solución es defendible, pero RNF-02 tampoco puede demostrarse solo leyendo el diseño. Necesita pruebas de concurrencia, pruebas de carga y criterios claros de aceptación. Hay que demostrar que dos solicitudes simultáneas que compiten por los mismos bloques reciben exactamente una respuesta exitosa y otra `409`, sin dejar documentos huérfanos.

## 6. El Ledger no queda inmutable solo por guardar snapshots

`commission_rate_snapshot` protege la reconstrucción histórica de una cita, pero no hace inmutable el Ledger. Son problemas diferentes:

- El snapshot conserva las condiciones de negocio usadas en la reserva.
- El Ledger conserva movimientos financieros.
- La inmutabilidad depende de permisos, validación de roles y controles de infraestructura.

Incluso con permisos que impidan `update` y `delete`, un usuario con privilegios administrativos sobre Atlas podría modificar los datos. Para una garantía más fuerte se necesitan controles de acceso separados, auditoría, respaldos protegidos y posiblemente almacenamiento externo de eventos. Por tanto, es correcto llamarlo “append-only a nivel de aplicación y permisos”, pero no “inmutable” de manera absoluta.

También falta una regla esencial: la creación de un asiento debe ser idempotente. Un webhook repetido o un reintento después de un commit ambiguo no debe crear dos comisiones. `transaction_id` y una clave única del evento del proveedor deben participar en esa protección.[^15_6][^15_7]

## 7. Hay una contradicción con el alcance del MVP

El texto sostiene que todas las correcciones son necesarias para el diseño actual, pero el SRS deja fuera de Fase 1:

- Liquidación bancaria semanal.
- Gestión de saldo negativo.
- Pagos físicos.
- Suspensión por deuda.

Por tanto, los tipos `physical_attendance_commission`, `payout_weekly` y la lógica de saldo negativo deben marcarse como futuros. Preparar el esquema está bien; implementarlos o presentarlos como operaciones activas del MVP contradice el alcance documentado.[^15_2]

## Veredicto corregido

La conclusión adecuada no es “modelo técnicamente blindado”. Es esta:

> El modelo incorpora decisiones técnicamente sólidas para el MVP, especialmente el uso de `time_slots`, índices únicos parciales, snapshots financieros y separación de estados. Sin embargo, ninguna de estas decisiones garantiza por sí sola la corrección completa. El cumplimiento depende de validaciones de dominio, transacciones, idempotencia, reglas monetarias de redondeo, control de permisos, pruebas de concurrencia y consistencia con el alcance del SRS.

Las correcciones más importantes son:

1. Definir si `idempotency_key` es obligatoria; si lo es, evitar presentarla como opcional.
2. Usar una biblioteca decimal o enteros, no confiar solamente en `Decimal128`.
3. Definir una máquina de estados para `appointment_status` y `payment_status`.
4. Probar exhaustivamente la concurrencia del modelo de `time_slots`.
5. Incluir idempotencia específica para webhooks y asientos del Ledger.
6. Diferenciar “append-only protegido” de “inmutabilidad absoluta”.
7. Mantener las liquidaciones, pagos físicos y saldo negativo fuera de la implementación del MVP.

Por ello, algunas correcciones son necesarias; otras son buenas prácticas; y el calificativo de “técnicamente blindado” sí es refutable.

<span style="display:none">[^15_10][^15_11][^15_12][^15_13][^15_14][^15_15][^15_16][^15_17][^15_8][^15_9]</span>

<div align="center">⁂</div>

[^15_1]: https://thecodebarbarian.com/a-nodejs-perspective-on-mongodb-34-decimal.html

[^15_2]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf

[^15_3]: https://www.mongodb.com/docs/manual/core/index-sparse/

[^15_4]: https://www.mongodb.com/docs/manual/core/index-partial/

[^15_5]: https://www.mongodb.com/docs/manual/core/index-unique/

[^15_6]: https://www.mongodb.com/community/forums/t/unique-index-transaction-e11000-duplicate-key-error-inside-transaction/132344

[^15_7]: https://fixdevs.com/blog/mongodb-duplicate-key-error/

[^15_8]: Modelo-de-datos-corregido\_-ReservaYa.pdf

[^15_9]: https://www.mongodb.com/docs/v6.0/core/index-sparse/

[^15_10]: https://www.mongodb.com/docs/v4.4/core/index-sparse/

[^15_11]: https://www.mongodb.com/docs/v7.0/core/index-partial/

[^15_12]: https://jira.mongodb.org/browse/SERVER-14322

[^15_13]: https://www.mongodb.com/docs/v8.0/core/index-sparse/

[^15_14]: https://stackoverflow.com/questions/28183109/dealing-with-mongodb-unique-sparse-compound-indexes

[^15_15]: https://www.mongodb.com/docs/manual/tutorial/unique-indexes-schema-validation/

[^15_16]: https://stackoverflow.com/questions/60854609/how-to-create-a-partial-unique-index-only-for-documents-that-do-not-contain-a-fi

[^15_17]: https://dev.to/franckpachot/exists-and-non-sparse-indexes-in-mongodb-and-in-other-documentdb-19e3


---

# ¿Y este? ¿cumple con los documentos y planteamientos del Stack tecnológico?

No tengas en cuenta las fases, porque realmente quiero implementar todo.

Sí, el **modelo de datos auditado** es compatible en términos generales con el stack tecnológico seleccionado, pero no cumple completamente todavía con todos los documentos y requisitos. Además, “compatible con el stack” no significa automáticamente “implementable sin ajustes”: hay decisiones que deben precisarse para MongoDB Atlas, AWS Lambda, Keycloak, SQS, WhatsApp, pagos y liquidaciones.

## Veredicto general

El documento es técnicamente consistente en estos aspectos:

- MongoDB Atlas como base documental multi-tenant.
- Node.js en AWS Lambda como backend.
- Angular como frontend.
- Keycloak como proveedor de identidad.
- Amazon SQS para procesamiento asíncrono.
- WhatsApp Business API para conversaciones y notificaciones.
- Groq para interpretación de intenciones.
- PayU o Wompi mediante una interfaz de pagos.
- Resend como canal de respaldo.
- Cloudflare R2 para respaldos.
- EventBridge para tareas programadas.

También mejora mucho el modelo con `tenant_id`, control de versiones, auditoría, soft delete, slots, snapshots financieros, Ledger, conversaciones de WhatsApp y notificaciones.[^16_1][^16_2]

Sin embargo, no afirmaría que está “blindado”. Hay contradicciones y vacíos que deben resolverse.

## 1. El modelo todavía no representa todas las relaciones de identidad

El SRS incluye cuatro tipos de usuario: administrador, dueño, profesional y cliente. El modelo agrega `tenant_users` como caché de RBAC, pero no define cómo se relaciona el dueño con el tenant ni cómo se distingue un administrador global de un usuario del negocio.

`tenant_users` debería incluir como mínimo:

```text
_id
tenant_id
keycloak_user_id
role
status
created_at
updated_at
```

Además, conviene definir las restricciones:

```javascript
db.tenant_users.createIndex(
  { tenant_id: 1, keycloak_user_id: 1 },
  { unique: true }
);
```

Para el administrador global, `tenant_id` puede ser nulo o no existir, pero no debe mezclarse sin explicación con usuarios normales de un tenant. Es mejor definir claramente que el rol `admin` es global y no depende de `tenant_id`, mientras `owner`, `professional` y `client` sí tienen contexto de tenant.

## 2. `tenant_users` no debe convertirse en la fuente de autenticación

El documento dice correctamente que Keycloak continúa siendo la fuente de verdad de identidad. Sin embargo, consultar un caché local de roles puede causar una revocación tardía si la sincronización falla.

La regla debería ser:

- Keycloak autentica y entrega la identidad.
- El backend valida el rol y el tenant.
- `tenant_users` acelera la autorización, pero no puede otorgar permisos que Keycloak ya revocó.
- Para operaciones críticas, se debe verificar el estado local y los claims del token.
- Las revocaciones deben tener un mecanismo de reconciliación.

El caché no debe describirse como una garantía de seguridad independiente. Es una optimización con una ventana de consistencia.

## 3. El diseño de `audit_logs` puede perder eventos

El documento propone Change Streams o Atlas Triggers ejecutados por un servicio independiente y menciona `resume_token`. La idea es buena, pero un listener que falla antes de persistir el evento puede perder trazabilidad si no administra correctamente el token y los reintentos.

Debe especificarse:

- Dónde se guarda el último `resume_token`.
- Cómo se procesan eventos repetidos.
- Cómo se evita duplicar registros.
- Qué ocurre si `audit_logs` está temporalmente indisponible.
- Si los cambios financieros también se auditan por Change Streams.
- Cómo se conservan los eventos antes de la purga TTL.

Además, si se exige auditoría de cambios críticos, un proceso asíncrono puede generar una demora. Por ello, para operaciones financieras y cambios de permisos conviene combinar:

- Registro de negocio dentro de la transacción.
- Auditoría detallada asíncrona mediante Change Streams.

No conviene depender únicamente del Change Stream para demostrar que una transacción crítica fue auditada.

## 4. `additionalProperties: false` entra en tensión con snapshots y metadatos

El documento exige validadores `$jsonSchema` con `additionalProperties: false` en todas las colecciones. Eso puede ser correcto, pero exige definir completamente todos los subdocumentos.

Por ejemplo, `client_info`, `service_snapshot`, `metadata`, `blocked_slots` y `schedule` deben tener sus propios esquemas. Si no se definen, una nueva propiedad legítima como `email_verified_at`, `refund_reason` o `provider_status` será rechazada por Atlas.

La regla no es un error, pero requiere disciplina de versionado del esquema. Conviene usar:

```text
schema_version: Number
```

y establecer un procedimiento formal para actualizar validadores antes de desplegar una nueva versión de Lambda.

## 5. El esquema de `plans` no cubre completamente un modelo freemium

`commission_rate` es insuficiente si el plan depende de volumen, límites o funciones.

El SRS menciona un modelo escalonado tipo freemium según plan o volumen. Por ello, `plans` debería considerar:[^16_2]

```text
name
commission_rate
fixed_fee
max_professionals
max_monthly_appointments
enabled_features
active
```

Si el porcentaje cambia en el tiempo, modificar el plan directamente puede afectar futuras reservas de manera ambigua. Hay dos opciones válidas:

- Crear una nueva versión del plan.
- Crear `plan_versions` con `effective_from` y `effective_to`.

En ambos casos, `plan_id_snapshot` y `commission_rate_snapshot` en `appointments` deben conservar lo aplicado a la reserva.

## 6. El Ledger tiene un problema semántico con los tipos de movimiento

El modelo incluye:

```text
payment_approved
payment_rejected
platform_commission
refund
```

Pero un pago rechazado normalmente no es un movimiento financiero positivo o negativo; es un evento de estado. Si se registra en el Ledger, debe definirse con claridad si `amount` vale cero o si el Ledger funcionará también como registro de eventos financieros.

Conviene separar:

- `payment_events`: aprobaciones, rechazos, errores y webhooks.
- `ledger`: movimientos monetarios que afectan saldos.

Si se mantiene todo en `ledger`, entonces debe documentarse:

```text
payment_rejected → amount = 0
payment_approved → amount positivo
platform_commission → amount negativo o cuenta separada
refund → amount negativo
```

También falta distinguir quién recibe o soporta cada valor. Un único `amount` no explica por sí solo si el dinero pertenece al cliente, a ReservaYa o al negocio.

Una estructura más clara sería:

```text
entry_type
direction
amount
account
```

Por ejemplo:

```text
entry_type: platform_commission
direction: debit
account: tenant_balance
amount: 10000
```


## 7. Falta diseñar formalmente las cuentas bancarias y liquidaciones

Como quieres implementar todo, el modelo no puede dejar la liquidación bancaria únicamente como un tipo futuro del Ledger. El SRS exige cuenta bancaria o método de cobro válido y verificado para transferencias.[^16_2]

Se requiere una colección como `payout_accounts`:

```text
_id
tenant_id
provider
account_type
account_token
account_last4
currency
verification_status
is_default
created_at
updated_at
```

No se deben almacenar números bancarios completos si el proveedor de pagos ofrece tokens o referencias seguras.

También se necesita `payouts`:

```text
_id
tenant_id
payout_account_id
period_start
period_end
amount
currency
status
provider_reference
requested_at
completed_at
```

La relación sería:

```text
tenants (1) ──────< (N) payout_accounts
tenants (1) ──────< (N) payouts
payouts (1) ──────< (N) ledger
```

Sin estas colecciones, RN-5.7 y RN-5.8 no tienen una representación completa.

## 8. Los pagos físicos no están modelados suficientemente

Si se implementará todo, el sistema necesita representar que una cita puede ser:

- Pago virtual anticipado.
- Pago físico en el establecimiento.
- Pago mixto, si el negocio lo permite.

`payment_status` y `ledger.type` no son suficientes para describirlo. Añadiría en `appointments`:

```text
payment_method: online | onsite
payment_status: pending | approved | rejected | refunded | partially_refunded
```

Para una cita física, la comisión se genera cuando el profesional marca `completed` o `no_show`, según las reglas de negocio. Esa transición debe ser idempotente; dos clics o dos solicitudes no pueden crear dos comisiones.

## 9. Hay una contradicción con RN-5.4, RN-5.5 y RN-5.6

El SRS define reglas distintas para cancelaciones:

- Cliente dentro del plazo: devolución menos costo de procesamiento.
- Negocio cancela: devolución del 100% al cliente.
- Cliente fuera del plazo o no-show: no devolución.[^16_2]

El modelo incluye `cancellation_tolerance_hours`, pero no conserva suficiente información para demostrar qué regla se aplicó. La cita debería guardar:

```text
cancellation:
  requested_at
  requested_by
  reason
  policy
  refund_amount
  processing_fee
  refund_reference
  resolved_at
```

Además, el Ledger debe registrar el reembolso real y la referencia devuelta por la pasarela. No basta con cambiar `payment_status` a `refunded`.

## 10. La expiración de pagos debe evitar borrar slots equivocados

El flujo indica que una Lambda marca como `expired` las citas pendientes y elimina sus slots en una transacción. Eso es correcto si la consulta filtra exactamente:

```text
status = pending_payment
created_at <= expiration_threshold
```

Pero la actualización debe protegerse contra una carrera con el webhook. Si el webhook confirma el pago al mismo tiempo que la Lambda expira la cita, uno de los procesos debe perder mediante una condición de versión o estado.

Por ejemplo:

```javascript
{
  _id: appointmentId,
  status: "pending_payment",
  version: expectedVersion
}
```

La transacción de expiración solo debe borrar slots si consiguió cambiar exitosamente el estado de la cita. Nunca debe eliminar slots basándose solamente en una consulta previa.

## 11. El índice de `idempotency_key` todavía debe definirse mejor

El documento usa:

```javascript
db.appointments.createIndex(
  { tenant_id: 1, idempotency_key: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotency_key: { $exists: true }
    }
  }
);
```

Esto es válido si existen documentos sin clave. Sin embargo, para una reserva nueva la clave debería ser obligatoria. También debe definirse cuánto tiempo se conserva.

Si se eliminan o purgan las citas antiguas, una clave reutilizada podría crear una reserva diferente. Hay dos opciones:

- Mantener la clave única durante toda la vida de la cita.
- Crear una colección `idempotency_keys` con TTL y resultado de la operación.

Para operaciones financieras y reservas, la segunda opción ofrece mayor control:

```text
idempotency_keys:
  tenant_id
  key
  operation
  response
  resource_id
  expires_at
```

En cualquier caso, el doble envío concurrente debe resolverse por índice y no únicamente con el `findOne` inicial.

## 12. La arquitectura de AWS tiene un problema con Change Streams

Un Change Stream necesita una conexión persistente para escuchar eventos. Una Lambda tradicional no es un buen proceso permanente para consumirlo, porque puede finalizar cuando termina la ejecución.

La arquitectura debe elegir claramente una alternativa:

- MongoDB Atlas Trigger que invoque Lambda.
- Un worker persistente desplegado en Railway o Render.
- Un proceso consumidor en ECS/Fargate.
- Un mecanismo basado en eventos generado por la propia aplicación.

Si se usa Atlas Trigger, debe documentarse que Atlas es el componente que escucha el Change Stream y que Lambda solo procesa el evento. Si se usa un worker, ese worker debe manejar reconexión, `resume_token`, duplicados y backoff.

Decir simplemente “Change Streams / Atlas Triggers” deja abierta una decisión importante de infraestructura.

## 13. R2 no debe considerarse automáticamente almacenamiento de logs de auditoría

Cloudflare R2 puede servir para respaldos y archivos de auditoría, pero no necesariamente debe ser el almacenamiento primario de `audit_logs`. El flujo de consulta del panel requiere búsquedas por tenant, actor, colección y fecha; MongoDB es más adecuado para esas consultas.

Una distribución razonable sería:

- MongoDB Atlas: auditoría consultable y reciente.
- Cloudflare R2: exportaciones, respaldos y archivo histórico.
- Política de retención: mover o copiar eventos antiguos a R2 antes de aplicar TTL en MongoDB.

Si se aplica TTL directamente sin archivado previo, se pierde la trazabilidad histórica.

## 14. El diseño de slots requiere considerar bloqueos administrativos

El modelo anti-cruce protege citas, pero RN-2.3 exige impedir reservas en horarios bloqueados. Si `blocked_slots` permanece como un arreglo dentro de `professionals`, los bloqueos no compiten mediante el índice único de `time_slots`.

Una reserva podría insertar un slot que también está dentro de un bloqueo, porque el bloqueo no ocupa la misma estructura.

La solución más consistente es representar los bloqueos como documentos en una colección `availability_blocks` o insertar slots de bloqueo en `time_slots` con un campo adicional:

```text
reservation_type: appointment | block
appointment_id: ObjectId | null
block_id: ObjectId | null
```

Así una cita y un bloqueo compiten por la misma clave única. Si se prefiere mantener `blocked_slots` embebido, la Lambda debe verificarlo dentro de la transacción y aceptar que la garantía depende de la lógica de aplicación.

Para máxima consistencia:

```text
time_slots:
  tenant_id
  professional_id
  slot_start
  occupation_type
  appointment_id
  block_id
```


## 15. La migración de granularidad sigue siendo compleja

Suspender reservas durante la migración es correcto, pero no basta con “recalcular `time_slots`”. Hay que definir qué pasa con:

- Citas cuyo inicio ya no está alineado.
- Duraciones que dejan de ser múltiplos del nuevo grid.
- Bloqueos existentes.
- Reservas pendientes de pago.
- Reintentos de clientes durante la suspensión.
- Lecturas de disponibilidad durante la migración.
- Fallo de la migración a mitad del proceso.

Una opción más segura es no permitir modificar la granularidad cuando existan reservas futuras. Es menos flexible, pero mucho más fácil de garantizar. Si se permite el cambio, se necesita una migración versionada y un `booking_status` que solo vuelva a `active` después de una verificación completa.

## 16. El requisito de SSR no está completamente resuelto

El SRS exige que la URL pública sea indexable y funcione sin JavaScript. “Angular” no garantiza eso por sí solo. El documento debe elegir entre:[^16_2]

- Angular SSR.
- Prerenderizado estático.
- Otra arquitectura frontend que cumpla SSR.

Además, el panel administrativo no necesita ser indexable. Conviene separar:

```text
Portal público: SSR o prerenderizado.
Panel administrativo: aplicación Angular autenticada.
```

Esto evita aplicar una exigencia de SEO a toda la aplicación.

## 17. El stack seleccionado tiene una inconsistencia con Resend

Resend es principalmente un proveedor de correo electrónico. El documento lo presenta como “Email/SMS”. Si se requiere SMS como respaldo, debe definirse otro proveedor compatible o declarar que el respaldo será únicamente por email.

La especificación debería decir:

```text
Resend: canal de correo electrónico.
Proveedor SMS: pendiente de selección o proveedor independiente.
```

No se debe afirmar que Resend cubre SMS sin validar la capacidad concreta contratada.

## 18. La abstracción de pagos no debe ocultar diferencias entre PayU y Wompi

La interfaz `plug-and-play` es una buena decisión, pero no significa que PayU y Wompi tengan idénticos flujos de:

- Creación de órdenes.
- Confirmación.
- Webhooks.
- Firmas.
- Reembolsos.
- Comisiones.
- Liquidaciones.
- Estados intermedios.
- Identificación del comercio receptor.

La interfaz interna debería normalizar eventos comunes:

```text
createPayment()
getPaymentStatus()
verifyWebhook()
refundPayment()
createPayout()
```

Y conservar en `metadata` los datos específicos del proveedor. Nunca se debe asumir que el proveedor retendrá automáticamente la comisión de ReservaYa si eso no está soportado por el producto contratado. La aplicación puede calcular la comisión, pero la distribución efectiva del dinero depende de las capacidades de la pasarela y del acuerdo comercial.

## 19. El flujo de WhatsApp requiere control de idempotencia

El modelo `whatsapp_conversations` registra conversaciones, pero falta proteger los mensajes repetidos. Meta puede reenviar eventos o el sistema puede procesar dos veces un mensaje de SQS.

El índice único sobre `whatsapp_message_id` es correcto, pero el consumidor también debe ser idempotente:

```text
recibir mensaje
→ insertar mensaje con clave única
→ si ya existe, no reprocesar
→ actualizar conversación
→ generar respuesta
```

Amazon SQS debe configurarse con:

- Cola de mensajes fallidos.
- Visibilidad adecuada.
- Reintentos limitados.
- Procesamiento idempotente.
- Backoff.
- Control de mensajes duplicados.

El HTTP 200 al webhook solo confirma recepción técnica; no significa que la reserva se haya procesado.

## 20. Las relaciones del modelo no son claves foráneas reales

La frase “todas las relaciones pasan obligatoriamente por `tenant_id`” describe una regla de aplicación, no una garantía automática de MongoDB. Una consulta podría combinar accidentalmente un `professional_id` de un tenant con un `service_id` de otro si no se validan ambos documentos.

Para hacerlo más difícil, las consultas de relación deben usar siempre claves compuestas lógicas:

```javascript
{
  tenant_id,
  _id: professionalId
}
```

y:

```javascript
{
  tenant_id,
  _id: serviceId
}
```

También conviene que las APIs nunca acepten solamente un identificador externo sin el tenant resuelto desde el contexto de autorización.

## 21. El requisito RNF-02 está redactado de forma demasiado absoluta

El modelo puede demostrar que una de dos reservas concurrentes por el mismo bloque es aceptada y la otra rechazada. Sin embargo, afirmar que se rechaza el 100% de solapamientos en menos de 2 segundos requiere una prueba de aceptación concreta.

Hay que definir:

- Cantidad de solicitudes simultáneas.
- Número de profesionales.
- Tamaño de la base.
- Latencia máxima y percentil utilizado.
- Número de repeticiones.
- Tasa de errores transitorios permitida.
- Comportamiento ante reintentos.

La implementación puede ser correcta y aun así fallar el requisito si la transacción supera los 2 segundos bajo carga. Conviene convertir RNF-02 en un criterio de prueba, no solo en una frase arquitectónica.

## Conclusión objetiva

El modelo auditado **sí es compatible con el stack tecnológico**, pero no está completamente alineado ni listo para implementar todo sin ajustes. Las correcciones más importantes son:

1. Definir `tenant_users` y la separación entre roles globales y roles por tenant.
2. Añadir `payout_accounts` y `payouts` para liquidaciones bancarias.
3. Modelar pagos físicos y su idempotencia.
4. Separar claramente eventos de pago y movimientos del Ledger.
5. Definir reglas de reembolso y costos de procesamiento.
6. Materializar bloqueos administrativos en el mismo mecanismo de slots.
7. Elegir una implementación concreta para Change Streams.
8. Aclarar que Resend cubre email, no necesariamente SMS.
9. Definir versionado de planes y tarifas.
10. Proteger la expiración y los webhooks con OCC e idempotencia.
11. Especificar la política de archivado antes del TTL de auditoría.
12. Definir SSR real para el portal público.

Por tanto, la valoración correcta sería: **arquitectura bien encaminada, compatible con las tecnologías seleccionadas y con una base de datos avanzada, pero aún requiere cerrar decisiones operativas y financieras antes de considerarse lista para implementación integral**.[^16_1][^16_2]

<span style="display:none">[^16_3]</span>

<div align="center">⁂</div>

[^16_1]: Modelo-de-Datos-ReservaYa-v2-Auditado.pdf

[^16_2]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-3.pdf

[^16_3]: Grupo-3.-Aterrizaje-Idea-Negocio.docx-2.pdf


---

# Haber, ayúdame a corregirlo de manera minuciosa si es lo mas conveniente. Aplica las correcciones y quiero totalmente adecuado el modelo de datos.

/\*\*

- ReservaYa — Script de creación de base de datos en MongoDB Atlas
- Ejecutar con mongosh conectado al cluster:

```
- mongosh "mongodb+srv://\<user>:\<pass>@\<cluster>.mongodb.net/reservaya" --file setup-reservaya-atlas.js
```

- 
- Orden de ejecución: no importa el orden entre colecciones (Mongo no valida FK),
- pero se respeta el orden lógico plans -> tenants -> resto.
\*/

use("reservaya");

// ============================================================
// 1. plans
// ============================================================
db.createCollection("plans", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["name", "commission_rate", "active", "version", "created_at", "updated_at"],
properties: {
name: { bsonType: "string" },
commission_rate: { bsonType: "decimal" },
active: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.plans.createIndex({ name: 1 }, { unique: true });

// ============================================================
// 2. tenants
// ============================================================
db.createCollection("tenants", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "plan_id", "timezone", "currency", "settings", "booking_status", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
plan_id: { bsonType: "objectId" },
timezone: { bsonType: "string" },
currency: { bsonType: "string", enum: ["COP", "USD"] },
settings: {
bsonType: "object",
required: ["slot_granularity_minutes", "cancellation_tolerance_hours", "payment_timeout_minutes", "advance_payment_percentage", "preferred_notification_channel"],
properties: {
slot_granularity_minutes: { bsonType: "int", minimum: 5 },
cancellation_tolerance_hours: { bsonType: "int", minimum: 0 },
payment_timeout_minutes: { bsonType: "int", minimum: 1 },
advance_payment_percentage: { bsonType: "int", minimum: 0, maximum: 100 },
preferred_notification_channel: { enum: ["whatsapp", "email", "sms"] }
}
},
booking_status: { enum: ["active", "suspended", "migration"] },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.tenants.createIndex({ tenant_id: 1 }, { unique: true });
db.tenants.createIndex({ deleted_at: 1 });

// ============================================================
// 3. services
// ============================================================
db.createCollection("services", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "price", "duration_minutes", "active", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
description: { bsonType: "string" },
price: { bsonType: "decimal" },
duration_minutes: { bsonType: "int", minimum: 1 },
active: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.services.createIndex({ tenant_id: 1, active: 1, deleted_at: 1 });
db.services.createIndex({ tenant_id: 1, name: 1 });

// ============================================================
// 4. professionals
// ============================================================
db.createCollection("professionals", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "services_ids", "schedule", "active", "keycloak_user_id", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
services_ids: { bsonType: "array", items: { bsonType: "objectId" } },
schedule: { bsonType: "object" },
blocked_slots: { bsonType: "array" },
active: { bsonType: "bool" },
keycloak_user_id: { bsonType: "string" },
version: { bsonType: "int", minimum: 1 },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.professionals.createIndex({ tenant_id: 1, active: 1, deleted_at: 1 });
db.professionals.createIndex({ tenant_id: 1, keycloak_user_id: 1 }, { unique: true });

// ============================================================
// 5. appointments
// ============================================================
db.createCollection("appointments", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "professional_id", "service_id", "service_snapshot", "commission_rate_snapshot",
"plan_id_snapshot", "source", "client_info", "start_time", "end_time", "status", "payment_status",
"version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
professional_id: { bsonType: "objectId" },
service_id: { bsonType: "objectId" },
service_snapshot: {
bsonType: "object",
required: ["name", "price", "duration_minutes"],
properties: {
name: { bsonType: "string" },
price: { bsonType: "decimal" },
duration_minutes: { bsonType: "int" }
}
},
commission_rate_snapshot: { bsonType: "decimal" },
plan_id_snapshot: { bsonType: "objectId" },
idempotency_key: { bsonType: "string" },
source: { enum: ["web", "whatsapp", "admin"] },
payment_reference: { bsonType: "string" },
client_info: {
bsonType: "object",
required: ["name", "habeas_data_accepted_at"],
properties: {
client_id: { bsonType: "string" },
name: { bsonType: "string" },
phone: { bsonType: "string" },
email: { bsonType: "string" },
habeas_data_accepted_at: { bsonType: "date" },
ip: { bsonType: "string" },
user_agent: { bsonType: "string" }
}
},
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
status: { enum: ["pending_payment", "confirmed", "completed", "no_show", "cancelled", "expired", "needs_reassignment"] },
payment_status: { enum: ["pending", "approved", "rejected", "refunded", "partially_refunded"] },
needs_reassignment: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.appointments.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{ unique: true, partialFilterExpression: { idempotency_key: { \$exists: true } } }
);
db.appointments.createIndex({ tenant_id: 1, professional_id: 1, start_time: 1 });
db.appointments.createIndex({ tenant_id: 1, "client_info.phone": 1, start_time: 1 });
db.appointments.createIndex({ tenant_id: 1, "client_info.email": 1, start_time: 1 });
db.appointments.createIndex({ tenant_id: 1, "client_info.client_id": 1, start_time: 1 });
db.appointments.createIndex(
{ tenant_id: 1, payment_reference: 1 },
{ unique: true, partialFilterExpression: { payment_reference: { \$exists: true } } }
);

// ============================================================
// 6. time_slots
// ============================================================
db.createCollection("time_slots", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "professional_id", "slot_start", "appointment_id", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
professional_id: { bsonType: "objectId" },
slot_start: { bsonType: "date" },
appointment_id: { bsonType: "objectId" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.time_slots.createIndex(
{ tenant_id: 1, professional_id: 1, slot_start: 1 },
{ unique: true }
);

// ============================================================
// 7. ledger (append-only)
// ============================================================
db.createCollection("ledger", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "transaction_id", "type", "amount", "currency", "status", "timestamp"],
properties: {
tenant_id: { bsonType: "string" },
transaction_id: { bsonType: "string" },
appointment_id: { bsonType: "objectId" },
payment_reference: { bsonType: "string" },
type: { enum: ["payment_approved", "payment_rejected", "platform_commission", "refund",
"physical_attendance_commission", "payout_weekly", "balance_adjustment"] },
amount: { bsonType: "decimal" },
currency: { bsonType: "string" },
commission_rate_snapshot: { bsonType: "decimal" },
status: { bsonType: "string" },
idempotency_key: { bsonType: "string" },
metadata: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.ledger.createIndex({ transaction_id: 1 }, { unique: true });
db.ledger.createIndex({ tenant_id: 1, timestamp: 1 });
db.ledger.createIndex({ tenant_id: 1, appointment_id: 1 });
db.ledger.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{ unique: true, partialFilterExpression: { idempotency_key: { \$exists: true } } }
);

// ============================================================
// 8. whatsapp_conversations
// ============================================================
db.createCollection("whatsapp_conversations", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["conversation_id", "tenant_id", "phone", "whatsapp_message_id", "status", "created_at", "updated_at"],
properties: {
conversation_id: { bsonType: "string" },
tenant_id: { bsonType: "string" },
phone: { bsonType: "string" },
whatsapp_message_id: { bsonType: "string" },
intent: { bsonType: "string" },
payload: { bsonType: "object" },
appointment_id: { bsonType: "objectId" },
status: { bsonType: "string" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.whatsapp_conversations.createIndex({ conversation_id: 1 }, { unique: true });
db.whatsapp_conversations.createIndex({ tenant_id: 1, phone: 1, created_at: -1 });
db.whatsapp_conversations.createIndex({ whatsapp_message_id: 1 }, { unique: true });

// ============================================================
// 9. notifications
// ============================================================
db.createCollection("notifications", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "appointment_id", "channel", "type", "status", "attempts", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
appointment_id: { bsonType: "objectId" },
channel: { enum: ["whatsapp", "email", "sms"] },
type: { enum: ["confirmation", "reminder", "cancellation"] },
status: { enum: ["pending", "sent", "failed", "fallback_sent"] },
provider_message_id: { bsonType: "string" },
attempts: { bsonType: "int", minimum: 0 },
last_error: { bsonType: "string" },
created_at: { bsonType: "date" },
sent_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.notifications.createIndex({ tenant_id: 1, appointment_id: 1, type: 1 });
db.notifications.createIndex({ status: 1, created_at: 1 });
db.notifications.createIndex({ created_at: 1 }, { expireAfterSeconds: 15552000 }); // 180 días

// ============================================================
// 10. audit_logs (alimentada por Change Streams / Atlas Triggers)
// ============================================================
db.createCollection("audit_logs", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "collection", "document_id", "operation", "actor", "timestamp"],
properties: {
tenant_id: { bsonType: "string" },
collection: { bsonType: "string" },
document_id: { bsonType: "objectId" },
operation: { enum: ["insert", "update", "replace", "delete"] },
actor: { bsonType: "string" },
before: { bsonType: ["object", "null"] },
after: { bsonType: ["object", "null"] },
resume_token: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "moderate", // moderate: no bloquea documentos legados si cambia el watcher
validationAction: "error"
});
db.audit_logs.createIndex({ tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 });
db.audit_logs.createIndex({ actor: 1, timestamp: -1 });
db.audit_logs.createIndex({ timestamp: 1 }, { expireAfterSeconds: 63072000 }); // 2 años

// ============================================================
// 11. tenant_users (caché RBAC)
// ============================================================
db.createCollection("tenant_users", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "keycloak_user_id", "role", "synced_at"],
properties: {
tenant_id: { bsonType: "string" },
keycloak_user_id: { bsonType: "string" },
role: { enum: ["owner", "professional", "client", "admin"] },
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.tenant_users.createIndex({ tenant_id: 1, keycloak_user_id: 1 }, { unique: true });

// ============================================================
// Habilitar pre/post-imagen para auditoría (Change Streams)
// Nota: en M0 el límite es de 5 change streams simultáneos.
// ============================================================
["tenants", "services", "professionals", "appointments"].forEach((coll) => {
db.runCommand({ collMod: coll, changeStreamPreAndPostImages: { enabled: true } });
});

print("✅ Base de datos 'reservaya' creada con 11 colecciones, validadores y índices.");

Sí: el script está bien encaminado, pero **no está listo para ejecutarse como modelo totalmente adecuado**. Tiene errores de implementación, validaciones incompletas y varias decisiones que contradicen el objetivo multi-tenant, la auditoría y los flujos financieros.

La corrección más importante es que debes distinguir entre:

- Campos obligatorios del documento.
- Campos opcionales.
- Reglas que MongoDB sí puede validar.
- Reglas que deben validarse en Lambda y dentro de transacciones.


## 1. Problema crítico: no usas `additionalProperties: false`

El documento anterior definía como principio que todas las colecciones debían usar:

```javascript
additionalProperties: false
```

Pero el script no lo incluye en ningún `$jsonSchema`. En consecuencia, MongoDB acepta campos no definidos, errores tipográficos y estructuras inesperadas. Por ejemplo, aceptaría accidentalmente `commision_rate` en lugar de `commission_rate`.

Si realmente quieres validación estricta, debes incluirlo en cada esquema. Sin embargo, al usar `additionalProperties: false`, debes declarar `_id` dentro de `properties`; MongoDB genera `_id` automáticamente y, si no está declarado, el validador puede rechazar los documentos.[^17_1][^17_2]

La estructura mínima debe ser:

```javascript
$jsonSchema: {
  bsonType: "object",
  additionalProperties: false,
  required: ["_id", "..."],
  properties: {
    _id: { bsonType: "objectId" },
    ...
  }
}
```

Esto obliga a mantener los esquemas sincronizados con cada versión del backend. No debes activarlo parcialmente sin revisar los documentos que ya existan.

## 2. El script no es idempotente

Si ejecutas el archivo dos veces, `db.createCollection()` fallará porque las colecciones ya existen. También puede fallar la creación de índices que ya estén creados con otra definición.

Para un script de instalación reutilizable debes usar una función que:

- Cree la colección si no existe.
- Actualice el validador si ya existe.
- Cree índices de forma segura.
- No destruya información existente.

Por ejemplo:

```javascript
function ensureCollection(name, options) {
  const exists = db.getCollectionNames().includes(name);

  if (!exists) {
    db.createCollection(name, options);
  } else {
    db.runCommand({
      collMod: name,
      validator: options.validator,
      validationLevel: options.validationLevel,
      validationAction: options.validationAction
    });
  }
}
```

Después reemplazarías cada `db.createCollection(...)` por:

```javascript
ensureCollection("plans", {
  validator: { /* esquema */ },
  validationLevel: "strict",
  validationAction: "error"
});
```

No es obligatorio para una instalación única, pero sí es necesario para migraciones y despliegues repetibles.

## 3. Falta incluir `name` y `deleted_at` coherentemente en `tenants`

La colección `tenants` exige `name`, pero no exige `created_by`, `updated_by` ni `deleted_at`, aunque el modelo auditado los presenta como parte de los campos transversales.

Si el principio es que las colecciones mutables tienen auditoría y soft delete, debes incluirlos en `required`:

```javascript
required: [
  "_id",
  "tenant_id",
  "name",
  "plan_id",
  "timezone",
  "currency",
  "settings",
  "booking_status",
  "version",
  "created_by",
  "updated_by",
  "deleted_at",
  "created_at",
  "updated_at"
]
```

También debes permitir `created_by` y `updated_by` como identificadores de usuario o sistema. Si quieres aceptar `"system"`:

```javascript
created_by: { bsonType: "string", minLength: 1 },
updated_by: { bsonType: "string", minLength: 1 }
```

Para `deleted_at`, la definición actual es correcta:

```javascript
deleted_at: { bsonType: ["date", "null"] }
```

Pero los documentos nuevos deben crearse con `deleted_at: null`, no simplemente omitirlo.

## 4. Falta validar el contenido de `timezone`

Actualmente solo validas:

```javascript
timezone: { bsonType: "string" }
```

Eso permite valores inválidos como `"Bogota"`, `"UTC-5"` o `"hora_local"`. MongoDB no valida fácilmente toda la base de zonas IANA, por lo que debes validar en Lambda usando una lista o biblioteca de zonas horarias.

Como mínimo, documenta:

```text
timezone debe usar identificadores IANA, por ejemplo America/Bogota.
```

No uses offsets fijos como `UTC-5`, porque no representan correctamente reglas históricas o cambios regionales.

## 5. `currency` necesita validación dependiente del tenant

La restricción:

```javascript
currency: { bsonType: "string", enum: ["COP", "USD"] }
```

es coherente con el SRS actual, pero debes validar también que la pasarela seleccionada soporte esa moneda y que todos los precios y pagos de una cita coincidan con la moneda del tenant.

La moneda no debería cambiarse libremente cuando existan citas o movimientos financieros futuros, porque podría alterar la interpretación de precios y saldos históricos. Conviene aplicar una regla similar a la de `slot_granularity_minutes`:

```text
No cambiar currency si existen citas pendientes, pagos pendientes o saldo financiero no liquidado.
```


## 6. `plans` necesita más información si implementarás el modelo completo

`commission_rate` está bien como base, pero no basta para un modelo freemium basado en plan o volumen. También puedes necesitar:

```text
fixed_fee
max_professionals
max_monthly_appointments
enabled_features
effective_from
effective_to
```

El problema más importante es temporal: si modificas `commission_rate` directamente en un plan, las nuevas reservas usarán el valor nuevo, pero no existe historial del plan. `appointments` conserva snapshots, lo cual protege las citas, pero no permite auditar completamente cómo cambió la tarifa.

La solución recomendada es usar una colección `plan_versions` o no modificar planes activos, sino crear nuevas versiones:

```text
plans (1) ──────< (N) plan_versions
plan_versions (1) ──────< (N) tenants
```

Si mantienes el modelo actual, al menos agrega:

```javascript
commission_rate: {
  bsonType: "decimal",
  minimum: 0,
  maximum: 1
}
```

El porcentaje debe expresarse como decimal entre 0 y 1, por ejemplo `0.10`, y no como `10`.

## 7. Los índices de `professionals` tienen un problema con soft delete

Este índice:

```javascript
db.professionals.createIndex(
  { tenant_id: 1, keycloak_user_id: 1 },
  { unique: true }
);
```

impide crear un nuevo profesional con el mismo usuario de Keycloak aunque el registro anterior haya sido eliminado lógicamente.

Si quieres permitir reutilizar la identidad después de un soft delete, utiliza un índice parcial:

```javascript
db.professionals.createIndex(
  { tenant_id: 1, keycloak_user_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      deleted_at: null
    }
  }
);
```

Pero esto exige que todos los documentos tengan `deleted_at: null` o una fecha. Si un documento no contiene el campo, no cumplirá exactamente el filtro `deleted_at: null` en todos los escenarios. Por eso es preferible exigir siempre el campo.

También debes validar que `services_ids` no contenga duplicados. MongoDB puede validar que sea un arreglo, pero no siempre es suficiente para imponer unicidad interna del array; la Lambda debe comprobarlo.

## 8. `blocked_slots` es demasiado flexible

Actualmente solo declaras:

```javascript
blocked_slots: { bsonType: "array" }
```

Esto acepta cualquier contenido dentro del arreglo: strings, números, objetos vacíos o estructuras incorrectas.

Debes definir los elementos:

```javascript
blocked_slots: {
  bsonType: "array",
  items: {
    bsonType: "object",
    additionalProperties: false,
    required: ["start_time", "end_time"],
    properties: {
      start_time: { bsonType: "date" },
      end_time: { bsonType: "date" },
      reason: { bsonType: "string" }
    }
  }
}
```

También falta validar que `start_time < end_time`. Esa comparación debe hacerla la Lambda, porque el `$jsonSchema` no es adecuado para comparar dos campos del mismo objeto.

## 9. `schedule` también está sin estructura formal

El campo:

```javascript
schedule: { bsonType: "object" }
```

permite cualquier cosa. Eso debilita RF-2.3, porque el sistema no tiene un formato obligatorio para los horarios.

Una estructura práctica es:

```javascript
schedule: {
  bsonType: "object",
  additionalProperties: false,
  properties: {
    monday: { bsonType: "array", items: { bsonType: "object" } },
    tuesday: { bsonType: "array", items: { bsonType: "object" } },
    wednesday: { bsonType: "array", items: { bsonType: "object" } },
    thursday: { bsonType: "array", items: { bsonType: "object" } },
    friday: { bsonType: "array", items: { bsonType: "object" } },
    saturday: { bsonType: "array", items: { bsonType: "object" } },
    sunday: { bsonType: "array", items: { bsonType: "object" } }
  }
}
```

Cada intervalo debe incluir:

```text
start: String en formato HH:mm
end: String en formato HH:mm
```

La Lambda debe verificar que:

- `start` y `end` tengan formato válido.
- `start < end`.
- No existan intervalos superpuestos el mismo día.
- El horario sea compatible con la granularidad del tenant.
- Los horarios partidos estén ordenados.


## 10. El modelo de `appointments` todavía permite estados incompatibles

El esquema permite cualquier combinación entre:

```text
status
payment_status
needs_reassignment
```

Por ejemplo, MongoDB aceptaría:

```text
status: "completed"
payment_status: "pending"
needs_reassignment: true
```

El validador confirma tipos y valores permitidos, pero no garantiza transiciones válidas. Debes definir reglas de dominio en Lambda, como:

```text
pending_payment + pending → válido
confirmed + approved → válido
completed + approved → válido
expired + rejected → válido
needs_reassignment + approved → provisional, no operativa
```

También debes corregir la descripción anterior que decía que una cita podía estar `confirmed` con un pago pendiente. Según el SRS, una cita solo se confirma cuando el anticipo fue aprobado.[^17_3]

## 11. Falta `payment_method`

Como quieres implementar pagos virtuales y físicos, `appointments` necesita distinguir el medio de pago:

```javascript
payment_method: {
  enum: ["online", "onsite"]
}
```

Para reservas online:

```text
payment_method: online
payment_status: pending
```

Para reservas físicas:

```text
payment_method: onsite
payment_status: not_required
```

Debes ampliar el enum de `payment_status`:

```javascript
payment_status: {
  enum: [
    "not_required",
    "pending",
    "approved",
    "rejected",
    "refunded",
    "partially_refunded"
  ]
}
```

Si todas las citas deben exigir anticipo según RN-5.2, entonces el pago físico debe configurarse como una excepción explícita del negocio. En caso contrario, el diseño contradice la regla “toda cita debe respaldarse con anticipo”.

## 12. Falta modelar correctamente los reembolsos

El esquema incluye `payment_reference`, pero no la información necesaria para RN-5.4, RN-5.5 y RN-5.6. Debes añadir algo similar a:

```text
cancellation:
  requested_at
  requested_by
  reason
  policy
  processing_fee
  refund_amount
  refund_reference
  resolved_at
```

La pasarela puede enviar un webhook repetido o tardío, así que también deberías guardar:

```text
payment_provider
payment_event_id
payment_updated_at
```

El índice único debe proteger el identificador del evento del proveedor, no solo la referencia general de pago.

## 13. Problema con la unicidad de `payment_reference`

El índice actual es:

```javascript
db.appointments.createIndex(
  { tenant_id: 1, payment_reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      payment_reference: { $exists: true }
    }
  }
);
```

Esto es razonable si la referencia solo es única dentro de cada tenant. Sin embargo, algunas pasarelas garantizan referencias globales, mientras otras usan identificadores únicos por comercio. Debes documentar cuál regla aplica al proveedor elegido.

Si la pasarela envía varias referencias para intentos diferentes de una misma cita, el modelo necesita una colección separada `payment_transactions`, porque una cita puede tener más de un intento de pago. Guardar un solo `payment_reference` en `appointments` no alcanza para:

- Primer intento rechazado.
- Segundo intento aprobado.
- Reembolso.
- Webhooks repetidos.
- Diferentes referencias del proveedor.


## 14. Debes agregar `payment_transactions`

Para implementar integralmente PayU o Wompi, recomiendo una colección separada:

```text
payment_transactions
  _id
  tenant_id
  appointment_id
  provider
  provider_transaction_id
  provider_event_id
  internal_reference
  amount
  currency
  status
  payment_method
  raw_metadata
  created_at
  updated_at
```

Índices:

```javascript
db.payment_transactions.createIndex(
  { tenant_id: 1, provider_transaction_id: 1 },
  { unique: true, partialFilterExpression: { provider_transaction_id: { $exists: true } } }
);

db.payment_transactions.createIndex(
  { tenant_id: 1, provider_event_id: 1 },
  { unique: true, partialFilterExpression: { provider_event_id: { $exists: true } } }
);

db.payment_transactions.createIndex(
  { tenant_id: 1, appointment_id: 1, created_at: -1 }
);
```

Esto deja `appointments.payment_reference` como referencia principal o última referencia, mientras la colección conserva el historial completo.

## 15. El Ledger no debe registrar automáticamente `payment_rejected` como dinero

Tu `ledger` permite:

```text
payment_approved
payment_rejected
platform_commission
refund
```

Pero un pago rechazado no necesariamente es un movimiento contable. Es principalmente un evento de pago. Si lo mantienes en el Ledger, debes definir que su `amount` sea cero. De lo contrario, el saldo podría interpretarse incorrectamente.

Una separación más limpia es:

```text
payment_transactions: eventos y estados de pago.
ledger: movimientos que afectan saldos.
```

El Ledger podría usar:

```text
customer_payment
platform_commission
tenant_credit
refund
processing_fee
payout
debt
```

Además, `status` actualmente es un string libre:

```javascript
status: { bsonType: "string" }
```

Debe restringirse:

```javascript
status: {
  enum: ["pending", "posted", "reversed", "failed"]
}
```


## 16. `ledger.idempotency_key` puede generar colisiones semánticas

El índice parcial:

```javascript
{ tenant_id: 1, idempotency_key: 1 }
```

es correcto solo si cada clave identifica exclusivamente un asiento. Pero si reutilizas la misma clave para varios eventos relacionados —por ejemplo, pago aprobado y comisión— el segundo asiento fallará.

Define una clave de negocio independiente por tipo de asiento:

```text
idempotency_key = provider_event_id + ":" + entry_type
```

También conviene añadir:

```text
source
source_event_id
account
direction
```

Sin esto, el sistema no puede explicar claramente a qué cuenta afecta cada importe.

## 17. La inmutabilidad del Ledger está incompleta en el script

El script crea la colección, pero no configura ningún rol de base de datos. La afirmación “inmutable” solo se cumple si realmente creas usuarios separados en Atlas:

- Usuario de reservas: lectura y escritura en colecciones operativas.
- Usuario financiero: `insert` y `find` en `ledger`.
- Usuario de auditoría: lectura en `audit_logs`.
- Usuario administrativo: acceso restringido y auditado.

MongoDB Atlas Database Access no convierte una colección en físicamente inmutable contra un administrador con privilegios superiores. Por ello, la redacción correcta es:

```text
Ledger append-only protegido por permisos de aplicación y base de datos.
```


## 18. `audit_logs` tiene un error conceptual con `before` y `after`

El esquema exige:

```javascript
required: [
  "tenant_id",
  "collection",
  "document_id",
  "operation",
  "actor",
  "timestamp"
]
```

pero no exige `resume_token`, aunque la recuperación del Change Stream depende de él. Si el listener crea un registro sin `resume_token`, no podrá reanudar de forma confiable.

Más importante: para un `insert` no existe una preimagen y para un `delete` no existe una postimagen; MongoDB documenta esas ausencias en Change Streams. Por eso debes permitir explícitamente `null`:[^17_4][^17_5]

```javascript
before: { bsonType: ["object", "null"] },
after: { bsonType: ["object", "null"] }
```

También debes definir qué ocurre si el cambio no tiene `tenant_id`, especialmente para operaciones globales sobre `plans` o usuarios administradores.

## 19. El `resume_token` puede no ser un objeto estable para guardar como clave

El `resume_token` se representa como `Object`, lo cual puede funcionar, pero no se debe usar como único mecanismo de deduplicación sin un índice. Añade un identificador del evento:

```text
event_id
```

y un índice único:

```javascript
db.audit_logs.createIndex(
  { event_id: 1 },
  { unique: true }
);
```

El consumidor debe intentar insertar el evento; si ya existe, debe considerarlo procesado. Esto es necesario porque Change Streams y SQS pueden producir reentregas.

## 20. El TTL de `audit_logs` contradice la idea de auditoría completa

El script elimina auditoría después de dos años:

```javascript
expireAfterSeconds: 63072000
```

Eso puede ser válido como política de retención, pero no puedes afirmar al mismo tiempo que proporciona trazabilidad completa indefinida. Antes del TTL deberías:

1. Exportar los logs a Cloudflare R2.
2. Verificar que el objeto se almacenó correctamente.
3. Registrar el periodo archivado.
4. Solo después permitir su purga en MongoDB.

Además, los logs que incluyan datos personales (`phone`, `email`, IP o user-agent) requieren una política de minimización y retención diferenciada.

## 21. La colección `notifications` tiene un TTL peligroso

El índice:

```javascript
db.notifications.createIndex(
  { created_at: 1 },
  { expireAfterSeconds: 15552000 }
);
```

elimina todos los documentos después de 180 días, incluidos los que podrían ser necesarios para demostrar RNF-16 y RNF-17.

El TTL debería aplicarse solo a estados que ya fueron archivados, o debes archivar primero. MongoDB permite índices TTL parciales:

```javascript
db.notifications.createIndex(
  { created_at: 1 },
  {
    expireAfterSeconds: 15552000,
    partialFilterExpression: {
      status: { $in: ["sent", "failed", "fallback_sent"] },
      archived: true
    }
  }
);
```

Para esto debes agregar:

```text
archived: Boolean
```

No debes purgar notificaciones `pending`.

## 22. Falta `tenant_id` en `plans`, y eso está bien

Aquí es importante no aplicar mecánicamente la regla “todas las colecciones deben incluir `tenant_id`”. `plans` es una colección global compartida, no una colección de negocio por tenant. Como varios tenants referencian el mismo plan, agregar `tenant_id` a `plans` sería incorrecto.

Por tanto, el principio debe corregirse a:

```text
Todas las colecciones operativas multi-tenant incluyen tenant_id.
Las colecciones globales de plataforma, como plans, no lo requieren.
```

Esto también aplica potencialmente a configuraciones globales, catálogos de monedas e idiomas y parámetros de la plataforma.

## 23. `tenant_users` está ausente

El script termina en `audit_logs` y no crea la colección `tenant_users`, aunque el modelo auditado la define como caché ligera de autorización.

Si se utilizará, debes agregarla. Si no se utilizará, debes eliminarla del modelo y dejar claro que toda autorización se basa en Keycloak y en consultas directas a MongoDB.

La estructura mínima sería:

```javascript
db.createCollection("tenant_users", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      additionalProperties: false,
      required: [
        "_id",
        "tenant_id",
        "keycloak_user_id",
        "role",
        "status",
        "synced_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string" },
        keycloak_user_id: { bsonType: "string" },
        role: {
          enum: ["owner", "professional", "client"]
        },
        status: {
          enum: ["active", "revoked"]
        },
        synced_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.tenant_users.createIndex(
  { tenant_id: 1, keycloak_user_id: 1 },
  { unique: true }
);
```

El rol `admin` global no debería obligatoriamente llevar `tenant_id`. Puedes manejarlo directamente en Keycloak o crear una colección independiente de administradores de plataforma.

## 24. Falta materializar los bloqueos en `time_slots`

Este es uno de los puntos funcionales más importantes. `blocked_slots` vive dentro de `professionals`, pero el índice único solo protege las citas insertadas en `time_slots`.

En consecuencia, un bloqueo administrativo no compite directamente con una reserva. La Lambda puede validarlo antes de reservar, pero dos operaciones concurrentes —crear un bloqueo y crear una reserva— todavía podrían cruzarse.

Para una garantía uniforme, crea una colección `availability_blocks` y materializa sus bloques en `time_slots`, o amplía `time_slots`:

```text
occupation_type: appointment | block
appointment_id: ObjectId o null
block_id: ObjectId o null
```

Ejemplo:

```javascript
{
  tenant_id,
  professional_id,
  slot_start,
  occupation_type: "block",
  appointment_id: null,
  block_id
}
```

Así el mismo índice único protege tanto citas como bloqueos. Si mantienes `blocked_slots` embebido, la protección contra concurrencia será de aplicación, no completamente del índice.

## 25. Falta una colección para cuentas y liquidaciones

Como quieres implementar también saldo negativo y transferencias semanales, necesitas al menos:

```text
payout_accounts
payouts
```


### `payout_accounts`

```text
_id
tenant_id
provider
account_type
account_token
last4
currency
verification_status
is_default
created_at
updated_at
```

No almacenes números bancarios completos si la pasarela permite tokenización.

### `payouts`

```text
_id
tenant_id
payout_account_id
period_start
period_end
amount
currency
status
provider_reference
created_at
completed_at
```

Índices sugeridos:

```javascript
db.payout_accounts.createIndex(
  { tenant_id: 1, is_default: 1 }
);

db.payouts.createIndex(
  { tenant_id: 1, period_start: 1, period_end: 1 },
  { unique: true }
);

db.payouts.createIndex(
  { tenant_id: 1, status: 1, created_at: -1 }
);
```

Sin estas colecciones, el Ledger puede registrar una intención de liquidación, pero no la cuenta destino, el periodo liquidado ni la respuesta del proveedor.

## 26. El supuesto de “retener automáticamente” la comisión debe verificarse

El SRS dice que la plataforma retiene la comisión antes de acreditar el saldo del negocio. Pero ese comportamiento depende del producto y contrato de la pasarela seleccionada. No puedes garantizarlo solo con una abstracción de Node.js.[^17_3]

La interfaz de pagos debe contemplar al menos:

```text
createPayment()
verifyWebhook()
getPaymentStatus()
refundPayment()
createPayout()
```

Y debes elegir una pasarela concreta antes de implementar el flujo real. PayU y Wompi pueden diferir en cuentas receptoras, referencias, reembolsos y liquidaciones.

La arquitectura puede ser “plug-and-play”, pero la operación financiera no es intercambiable sin adaptar capacidades específicas del proveedor.

## 27. Las transacciones MongoDB requieren un entorno compatible

El script utiliza el modelo de slots y el diseño depende de transacciones ACID. El cluster debe operar como replica set o cluster sharded compatible con transacciones. En Atlas esto puede funcionar incluso en entornos gratuitos según las capacidades disponibles, pero debe verificarse el tier concreto antes de prometer rendimiento y concurrencia.[^17_6]

Además, una transacción no debe envolver llamadas HTTP a PayU, Wompi, Keycloak, Groq o WhatsApp. Las llamadas externas deben ejecutarse fuera de la transacción, usando estados intermedios e idempotencia.

## 28. El sharding documentado no está implementado

El modelo anterior menciona una shard key candidata:

```text
{ tenant_id: 1, _id: 1 }
```

Pero el script no configura ni documenta realmente el sharding. Eso no es un problema si solo estás preparando el modelo, pero no debes decir que el script deja el sharding listo.

Además, cambiar a un cluster sharded posteriormente puede requerir evaluar las consultas, cardinalidad de tenants, tamaño de documentos y distribución de carga. Una shard key candidata no garantiza que no habrá cambios de arquitectura.

## 29. La auditoría por Change Streams no registra necesariamente al actor

Un Change Stream observa el cambio de MongoDB, pero no conoce automáticamente quién fue el usuario de Keycloak que originó la operación. El campo `actor` no aparecerá mágicamente en el evento.

Para conservar el actor debes:

- Incluir `updated_by` en cada actualización.
- Propagar el actor desde Lambda.
- O utilizar metadatos/contexto adicional en una capa de auditoría.

Si una actualización solo registra `updated_at`, el watcher no puede deducir de forma confiable qué usuario la causó. Por eso la frase “Change Streams evita omisiones de auditoría” es demasiado absoluta.

## 30. El script debe agregar colecciones faltantes

Si quieres implementar todo lo descrito, las colecciones mínimas ya no son 11. Como mínimo deberías considerar:

```text
plans
tenants
tenant_users
services
professionals
appointments
time_slots
availability_blocks
payment_transactions
ledger
whatsapp_conversations
notifications
audit_logs
payout_accounts
payouts
```

Opcionalmente puedes agregar:

```text
plan_versions
tenant_plan_history
idempotency_keys
```

No todas son estrictamente obligatorias para un prototipo, pero varias sí son necesarias para implementar completamente los requisitos financieros, de disponibilidad, auditoría y mensajería.

## Cambios mínimos prioritarios

Antes de ejecutar el script, corregiría primero estos puntos:

1. Agregar `additionalProperties: false` y declarar `_id` en cada validador.
2. Hacer el script idempotente mediante `createCollection`/`collMod`.
3. Agregar `tenant_users`.
4. Agregar `payment_transactions`.
5. Agregar `payout_accounts` y `payouts`.
6. Separar o materializar los bloqueos en `time_slots`.
7. Definir formalmente `schedule` y `blocked_slots`.
8. Agregar `payment_method`, estados de pago y datos de reembolso.
9. Corregir los estados del Ledger y definir qué movimientos afectan saldo.
10. Agregar `event_id` y estrategia de deduplicación en `audit_logs`.
11. No aplicar TTL a auditoría y notificaciones sin archivado previo.
12. Definir cómo se obtiene y conserva el actor de auditoría.
13. Verificar firma, monto, moneda y evento único en cada webhook.
14. No llamar servicios externos dentro de transacciones MongoDB.
15. Corregir la afirmación de que el esquema ya garantiza completamente RNF-02 y RNF-19.

## Veredicto final

El script es una buena base inicial, pero **no es todavía un modelo de datos totalmente adecuado ni un script de producción**. Los principales errores no están en la sintaxis básica de los índices, sino en la diferencia entre el modelo conceptual y lo que realmente valida MongoDB.

La versión actual sí cubre parcialmente:

- Multi-tenancy lógico.
- Catálogo de servicios.
- Profesionales.
- Reservas.
- Slots.
- Idempotencia básica.
- Ledger inicial.
- Conversaciones de WhatsApp.
- Notificaciones.
- Auditoría conceptual.

Pero todavía necesita correcciones para cubrir integralmente:

- Pagos con múltiples intentos.
- Reembolsos.
- Liquidaciones.
- Pagos físicos.
- Bloqueos concurrentes.
- Auditoría confiable.
- RBAC por tenant.
- Validación estricta de documentos.
- Retención y archivado.
- Reconciliación con proveedores externos.

Mi recomendación es no corregir solo dos o tres líneas. Conviene revisar el script como una **migración de esquema completa**, porque el modelo conceptual ya creció más allá de las once colecciones que actualmente crea.

<span style="display:none">[^17_10][^17_11][^17_12][^17_13][^17_14][^17_15][^17_16][^17_17][^17_7][^17_8][^17_9]</span>

<div align="center">⁂</div>

[^17_1]: https://www.mongodb.com/docs/manual/core/schema-validation/specify-json-schema/json-schema-tips/

[^17_2]: https://www.mongodb.com/docs/v7.0/core/schema-validation/specify-json-schema/json-schema-tips/

[^17_3]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-3.pdf

[^17_4]: https://www.mongodb.com/docs/manual/changeStreams/

[^17_5]: https://www.mongodb.com/docs/v8.2/changestreams/

[^17_6]: https://www.mongodb.com/community/forums/t/is-there-any-way-to-use-transactions-with-m0-sandbox/7847

[^17_7]: Modelo-de-Datos-ReservaYa-v2-Auditado.pdf

[^17_8]: https://www.mongodb.com/docs/manual/reference/change-events/update/

[^17_9]: https://www.mongodb.com/docs/manual/reference/cluster-parameters/changeStreamOptions/

[^17_10]: https://www.mongodb.com/docs/drivers/java/sync/current/logging-monitoring/change-streams/

[^17_11]: https://stackoverflow.com/questions/48491556/mongodb-jsonschema-validation-additionalproperties

[^17_12]: https://www.mongodb.com/docs/manual/core/schema-validation/specify-json-schema/

[^17_13]: https://www.mongodb.com/docs/v7.0/reference/change-events/update/

[^17_14]: https://oneuptime.com/blog/post/2026-03-31-mongodb-change-stream-pre-post-image/view

[^17_15]: https://medium.com/mongodb/json-schema-validation-and-business-rules-in-mongodb-3-6-25d3832408e

[^17_16]: https://www.devtools.tools/blog/mongodb-jsonschema-validation

[^17_17]: https://gist.github.com/zzpzaf/ecfcadbd801946b510031f11842a14b1


---

# No estoy de acuerdo con estas correcciones que dices: Restricción de propiedades: El feedback asume que el uso de additionalProperties: false bloqueará nuevas propiedades, pero tu script no contiene esta declaración en los validadores, por lo que MongoDB permitirá datos adicionales por defecto.

Exclusión de pagos rechazados: El modelo especifica que la colección ledger es append-only e incluye explícitamente payment_rejected como un evento válido dentro de su enumeración. Retirarlo rompería la centralización de la trazabilidad financiera.

Pagos físicos (onsite): Los requisitos funcionales RF-4.3 y RF-4.4 exigen el pago de un anticipo a través de la pasarela integrada como condición ineludible para confirmar una reserva. Permitir confirmaciones físicas anula la regla de negocio que garantiza la retención automática de comisiones de la plataforma sobre los cobros en línea.

Colisiones en expiración: El script ya previene las condiciones de carrera señaladas al incorporar el campo version en la colección appointments para aplicar Concurrencia Optimista (OCC), protegiendo los cambios ante flujos concurrentes como webhooks y cronjobs.

Con estas si:

Cuentas y liquidaciones bancarias: Las reglas de negocio RN-5.7 y RN-5.8 exigen que los saldos se transfieran semanalmente a una cuenta bancaria registrada y verificada. Para sostener este proceso financiero integral, es indispensable crear las colecciones payout_accounts y payouts.

Protección transaccional de bloqueos: Actualmente, blocked_slots opera como un arreglo dentro de la colección professionals, lo que evade el índice único de time_slots. Para cumplir con la regla RN-2.3 que prohíbe agendar en horarios inhabilitados, debes insertar los bloqueos directamente en time_slots (por ejemplo, con occupation_type: "block").

Trazabilidad de cancelaciones: Las reglas RN-5.4, RN-5.5 y RN-5.6 estipulan condiciones estrictas sobre quién asume el costo de procesamiento dependiendo del autor de la cancelación y el plazo. Los campos actuales status y payment_statusson insuficientes; requieres un subdocumento en appointments que registre el responsable, el motivo y las tarifas retenidas.

Rol de administrador global: En la colección tenant_users, el campo tenant_id está definido como obligatorio. Sin embargo, el requisito RF-1.8 indica que el administrador da de alta nuevos inquilinos a nivel plataforma. Debes ajustar el esquema para que el rol global de administrador no dependa de un inquilino específico y mantenga la coherencia en la autorización.

Tienes razón en varios desacuerdos. Mi revisión anterior mezcló correcciones indispensables con mejoras de robustez que no necesariamente debían imponerse al modelo actual. La posición técnicamente correcta es más matizada.

## En qué tienes razón

### `additionalProperties: false`

Correcto: el script que mostraste **no contiene** `additionalProperties: false`; por tanto, MongoDB permitirá propiedades adicionales. Mi observación no era que el script ya las estuviera bloqueando, sino que el documento auditado lo declaraba como principio de diseño pero el script no lo implementaba.

Eso sí: agregar `additionalProperties: false` **no es obligatorio** para que ReservaYa funcione ni para cumplir los requisitos del SRS. Es una decisión de endurecimiento del esquema. En MongoDB puede volver más costosas las evoluciones de documentos, sobre todo con subdocumentos como `metadata`, `payload`, `schedule`, `client_info` o eventos de pasarela.

La corrección razonable no es “ponerlo en todas las colecciones sin excepción”, sino:

- Aplicarlo a documentos estables y críticos: `plans`, `tenants`, `services`, `appointments`, `time_slots`, `payouts`.
- Ser más flexible en campos externos o evolutivos: `ledger.metadata`, `payment_transactions.raw_metadata`, `whatsapp_conversations.payload`.
- Versionar el esquema con `schema_version` si se activa esa restricción.

MongoDB indica que `additionalProperties: false` rechaza campos no definidos; por esa razón, si se aplica debe declararse también `_id` y todas las propiedades permitidas.[^18_1][^18_2]

### Mantener `payment_rejected` en `ledger`

También tienes razón: no es necesario retirar `payment_rejected` del Ledger. El modelo puede usar `ledger` como un registro append-only de eventos financiero-operativos, no únicamente como libro de movimientos que afectan saldo.

La corrección no es eliminarlo, sino **definir su semántica**:

```text
payment_approved:
  amount > 0
  afecta saldo o representa dinero recibido

payment_rejected:
  amount = 0
  no afecta saldo
  registra el intento, la referencia y el motivo

platform_commission:
  amount < 0 respecto al saldo acreditado al tenant
  registra la comisión de ReservaYa

refund:
  amount < 0 respecto al saldo del negocio o crédito previamente registrado
  registra devolución efectiva

payout_weekly:
  amount < 0 respecto al saldo pendiente del tenant
  registra una transferencia al negocio
```

Con esa convención, `payment_rejected` no “corrompe” el Ledger: sirve como evento trazable y ayuda a cumplir RNF-19, que exige registrar transacciones aprobadas, rechazadas y reembolsadas.[^18_3]

La alternativa de separar `payment_transactions` y `ledger` sigue siendo una arquitectura más limpia cuando hay múltiples intentos, reintentos, webhooks, devoluciones y conciliación compleja. Pero no es obligatorio eliminar `payment_rejected` de `ledger`.

### Pagos físicos en sitio

Tienes razón respecto al SRS: RF-4.4 y RN-5.2 indican que el anticipo es condición para confirmar una reserva. El modelo no debería permitir una cita plenamente `confirmed` con pago exclusivamente físico si el anticipo online es obligatorio.[^18_3]

Mi planteamiento anterior fue demasiado amplio al sugerir `payment_method: onsite` como alternativa equivalente al pago online. Eso abriría una contradicción con los requisitos actuales.

La corrección apropiada es:

```text
Toda cita confirmada debe tener anticipo aprobado mediante PayU o Wompi.

payment_status = approved
appointment.status = confirmed
```

Los pagos físicos, si se implementan, deben representar **el saldo restante del servicio**, no sustituir el anticipo obligatorio. Por ejemplo:

```text
service total: 50.000 COP
anticipo online: 15.000 COP
saldo presencial: 35.000 COP
```

Por tanto, un mejor campo sería:

```javascript
payment_summary: {
  total_price: Decimal128,
  advance_required: Decimal128,
  advance_paid: Decimal128,
  remaining_on_site: Decimal128
}
```

Así preservas la regla de anticipo y, si implementas pago físico, lo limitas al valor pendiente, no al flujo de confirmación.

### OCC y la expiración de pagos

Tienes razón en que incluir `version` permite proteger la competencia entre el cron de expiración y el webhook de pago. Pero falta una condición: el campo `version` por sí solo no previene nada si las Lambdas no lo usan en el filtro de actualización.

Esto **sí** debe implementarse así:

```javascript
const result = await db.appointments.updateOne(
  {
    _id: appointmentId,
    tenant_id: tenantId,
    status: "pending_payment",
    payment_status: "pending",
    version: expectedVersion
  },
  {
    $set: {
      status: "confirmed",
      payment_status: "approved",
      updated_at: new Date(),
      updated_by: "webhook:wompi"
    },
    $inc: {
      version: 1
    }
  },
  { session }
);
```

Y para el cron de expiración:

```javascript
const result = await db.appointments.updateOne(
  {
    _id: appointmentId,
    tenant_id: tenantId,
    status: "pending_payment",
    payment_status: "pending",
    version: expectedVersion
  },
  {
    $set: {
      status: "expired",
      payment_status: "rejected",
      updated_at: new Date(),
      updated_by: "system:payment-expiration"
    },
    $inc: {
      version: 1
    }
  },
  { session }
);
```

Solo si `modifiedCount === 1`, la operación que ganó debe crear o eliminar los `time_slots`, dentro de la **misma transacción**. La otra operación recibe `modifiedCount === 0`, vuelve a leer la cita y actúa según su estado final.

Es decir: OCC sí resuelve la colisión, pero solo si se implementa como comparación y actualización condicional; declarar `version` en el esquema no basta.

## Correcciones con las que coincido

Las cuatro correcciones que aceptas son necesarias para implementar todo el alcance, no solo el MVP.

### Cuentas y liquidaciones

Correcto. RN-5.7 y RN-5.8 requieren liquidación semanal y una cuenta o método de cobro válido y verificado. `ledger` puede registrar el movimiento, pero no modela la cuenta destino, su verificación ni el ciclo de vida de una transferencia.[^18_3]

Se deben agregar estas colecciones.

```javascript
payout_accounts:
  _id
  tenant_id
  provider
  account_type
  account_token
  account_last4
  currency
  verification_status
  is_default
  created_at
  updated_at
```

```javascript
payouts:
  _id
  tenant_id
  payout_account_id
  period_start
  period_end
  gross_amount
  commissions_amount
  refunds_amount
  debt_amount
  net_amount
  currency
  status
  provider_reference
  created_at
  completed_at
```

Estados recomendados para `payouts`:

```text
pending
processing
paid
failed
cancelled
```

El sistema debe usar un índice único sobre el periodo de liquidación para evitar pagar dos veces el mismo periodo:

```javascript
db.payouts.createIndex(
  {
    tenant_id: 1,
    period_start: 1,
    period_end: 1
  },
  {
    unique: true
  }
);
```


### Bloqueos dentro del modelo de slots

Correcto. Si `blocked_slots` queda solo como arreglo en `professionals`, la garantía de no solapamiento depende de una consulta previa de la Lambda. Eso deja una ventana de concurrencia entre bloquear un horario y reservarlo.

La corrección más consistente es extender `time_slots` para que represente toda ocupación de agenda:

```javascript
{
  tenant_id: String,
  professional_id: ObjectId,
  slot_start: ISODate,
  occupation_type: "appointment" | "block",
  appointment_id: ObjectId | null,
  block_id: ObjectId | null,
  created_at: ISODate
}
```

Y mantener el índice único:

```javascript
db.time_slots.createIndex(
  {
    tenant_id: 1,
    professional_id: 1,
    slot_start: 1
  },
  {
    unique: true
  }
);
```

Una cita intenta insertar `occupation_type: "appointment"`; un bloqueo intenta insertar `occupation_type: "block"`. Ambos compiten por la misma clave y uno falla con `E11000`.

Para no depender de un array embebido, es mejor crear una colección `availability_blocks`:

```javascript
availability_blocks:
  _id
  tenant_id
  professional_id
  start_time
  end_time
  reason
  status
  created_by
  created_at
  cancelled_at
```

Esta colección conserva la intención del bloqueo y `time_slots` materializa sus bloques discretos.

### Trazabilidad de cancelaciones

Correcto. `status: cancelled` y `payment_status: refunded` no indican:

- Quién solicitó la cancelación.
- Cuándo se solicitó.
- Si ocurrió dentro o fuera de plazo.
- Qué regla fue aplicada.
- Cuánto se devolvió.
- Cuánto retuvo la pasarela.
- Qué referencia devolvió PayU o Wompi.
- Si la cancelación fue causada por el negocio.
- Si corresponde una deuda para el negocio.

Debes añadir en `appointments`:

```javascript
cancellation: {
  requested_by: "client" | "owner" | "professional" | "system",
  requested_at: ISODate,
  reason: String,
  policy_applied: "client_within_window" |
                  "client_outside_window" |
                  "business_cancelled" |
                  "no_show",
  processing_fee_amount: Decimal128,
  refund_amount: Decimal128,
  refund_status: "not_applicable" | "pending" | "approved" | "failed",
  refund_reference: String,
  resolved_at: ISODate
}
```

Los valores reales también deben aparecer como nuevos asientos en `ledger`; el subdocumento facilita consultar la cita, mientras el Ledger conserva la trazabilidad financiera inmutable.

### Administrador global

Correcto. El administrador de plataforma no pertenece a un tenant individual: da de alta negocios y gestiona configuraciones globales, como planes y comisiones.[^18_3]

Por tanto, no debes guardar administradores globales en `tenant_users` con un `tenant_id` ficticio. Hay dos alternativas limpias:


| Alternativa | Uso recomendado |
| :-- | :-- |
| Solo Keycloak | Si los roles globales ya viven en un Realm de plataforma y no necesitas cachear administradores en MongoDB |
| Colección `platform_users` | Si necesitas auditoría, caché o configuración adicional para administradores globales |

La opción más clara es separar contextos:

```javascript
tenant_users:
  tenant_id
  keycloak_user_id
  role: "owner" | "professional" | "client"
  status
  synced_at
```

```javascript
platform_users:
  keycloak_user_id
  role: "admin"
  status
  synced_at
```

Así no mezclas autorización global con autorización asociada a un negocio.

## Corrección adicional necesaria: modelo de pagos

Aunque no la incluiste en las correcciones aceptadas, sigue siendo recomendable agregar una colección `payment_transactions`. No porque el Ledger esté mal, sino porque una cita puede tener varios intentos de pago.

Ejemplo realista:

```text
Intento 1: cliente intenta pagar → rechazado.
Intento 2: cliente reintenta → aprobado.
Intento 3: cliente cancela dentro del plazo → se solicita reembolso.
Intento 4: la pasarela reporta el reembolso aprobado.
```

Un único `appointments.payment_reference` no representa bien esa secuencia.

```javascript
payment_transactions:
  _id
  tenant_id
  appointment_id
  provider
  provider_transaction_id
  provider_event_id
  internal_reference
  operation
  status
  amount
  currency
  raw_metadata
  created_at
  updated_at
```

```text
operation:
  payment
  refund
  payout
```

```text
status:
  pending
  approved
  rejected
  failed
  refunded
  partially_refunded
```

Índices esenciales:

```javascript
db.payment_transactions.createIndex(
  {
    tenant_id: 1,
    provider: 1,
    provider_transaction_id: 1
  },
  {
    unique: true,
    partialFilterExpression: {
      provider_transaction_id: { $exists: true }
    }
  }
);

db.payment_transactions.createIndex(
  {
    provider: 1,
    provider_event_id: 1
  },
  {
    unique: true,
    partialFilterExpression: {
      provider_event_id: { $exists: true }
    }
  }
);

db.payment_transactions.createIndex(
  {
    tenant_id: 1,
    appointment_id: 1,
    created_at: -1
  }
);
```

El webhook se deduplica por `provider_event_id`; eso es más fiable que deduplicar solamente por `payment_reference`.

## Modelo corregido de entidades

Si implementas todo lo planteado, el conjunto coherente de colecciones quedaría así:

```text
plans
tenants
platform_users
tenant_users
services
professionals
availability_blocks
appointments
time_slots
payment_transactions
ledger
payout_accounts
payouts
whatsapp_conversations
notifications
audit_logs
```

Las relaciones principales serían:

```text
plans (1) ──────< (N) tenants

tenants (1) ────< (N) tenant_users
tenants (1) ────< (N) services
tenants (1) ────< (N) professionals
tenants (1) ────< (N) availability_blocks
tenants (1) ────< (N) appointments
tenants (1) ────< (N) time_slots
tenants (1) ────< (N) payment_transactions
tenants (1) ────< (N) ledger
tenants (1) ────< (N) payout_accounts
tenants (1) ────< (N) payouts
tenants (1) ────< (N) notifications
tenants (1) ────< (N) whatsapp_conversations
tenants (1) ────< (N) audit_logs

professionals (N) >────< (N) services
professionals (1) ────< (N) availability_blocks
professionals (1) ────< (N) appointments
professionals (1) ────< (N) time_slots

services (1) ──────────< (N) appointments

appointments (1) ──────< (N) time_slots
appointments (1) ──────< (N) payment_transactions
appointments (1) ──────< (N) ledger
appointments (1) ──────< (N) notifications

availability_blocks (1) ─< (N) time_slots

payout_accounts (1) ───< (N) payouts
payouts (1) ───────────< (N) ledger
```


## Conclusión

Tu desacuerdo está fundamentado:

- No era obligatorio imponer `additionalProperties: false` en todo.
- No era correcto obligar a sacar `payment_rejected` de `ledger`.
- No era compatible con RF-4.4 permitir citas confirmadas sin anticipo online.
- OCC sí protege la carrera webhook–cron, siempre que se aplique con filtros condicionales y transacciones.

Y las cuatro correcciones que aceptas sí deben entrar si quieres implementar el alcance completo:

1. `payout_accounts` y `payouts`.
2. `availability_blocks` más materialización en `time_slots`.
3. Subdocumento de cancelación y reembolso.
4. Separación entre usuarios de tenant y administradores globales.

Añadiría además `payment_transactions` como quinta corrección estructural. No sustituye el Ledger: complementa el historial técnico de pagos, mientras `ledger` preserva el registro financiero append-only.

<div align="center">⁂</div>

[^18_1]: https://www.mongodb.com/docs/manual/core/schema-validation/specify-json-schema/json-schema-tips/

[^18_2]: https://www.mongodb.com/docs/v7.0/core/schema-validation/specify-json-schema/json-schema-tips/

[^18_3]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-3.pdf


---

# Verifica si este script cumple con las correcciones:

\<revised_thinking>
Esquema transaccional y parámetros iniciales validados.
Transformación directa de restricciones finales: colecciones financieras (payouts, payout_accounts) instanciadas; polimorfismo de bloqueos inyectado en time_slots; dependencia estricta de tenant_id removida en tenant_users para admitir rol global; y subdocumento de conciliación adherido a appointments.
\</revised_thinking>

El script de base de datos ha sido reestructurado con las colecciones payout_accounts y payouts, el subdocumento cancellation en appointments, soporte de administrador global en tenant_users, y protección transaccional de bloqueos en time_slots.
JavaScript
/\*\*

- ReservaYa — Script de creación de base de datos en MongoDB Atlas
- Ejecutar con mongosh conectado al cluster:

```
- mongosh "mongodb+srv://\<user>:\<pass>@\<cluster>.mongodb.net/reservaya" --file setup-reservaya-atlas.js
```

- 
- Orden de ejecución respetando lógica relacional plans -> tenants -> resto.
- Se incluyen 13 colecciones con protección estricta.
\*/

use("reservaya");

// ============================================================
// 1. plans
// ============================================================
db.createCollection("plans", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["name", "commission_rate", "active", "version", "created_at", "updated_at"],
properties: {
name: { bsonType: "string" },
commission_rate: { bsonType: "decimal" },
active: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.plans.createIndex({ name: 1 }, { unique: true });

// ============================================================
// 2. tenants
// ============================================================
db.createCollection("tenants", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "plan_id", "timezone", "currency", "settings", "booking_status", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
plan_id: { bsonType: "objectId" },
timezone: { bsonType: "string" },
currency: { bsonType: "string", enum: ["COP", "USD"] },
settings: {
bsonType: "object",
required: ["slot_granularity_minutes", "cancellation_tolerance_hours", "payment_timeout_minutes", "advance_payment_percentage", "preferred_notification_channel"],
properties: {
slot_granularity_minutes: { bsonType: "int", minimum: 5 },
cancellation_tolerance_hours: { bsonType: "int", minimum: 0 },
payment_timeout_minutes: { bsonType: "int", minimum: 1 },
advance_payment_percentage: { bsonType: "int", minimum: 0, maximum: 100 },
preferred_notification_channel: { enum: ["whatsapp", "email", "sms"] }
}
},
booking_status: { enum: ["active", "suspended", "migration"] },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.tenants.createIndex({ tenant_id: 1 }, { unique: true });
db.tenants.createIndex({ deleted_at: 1 });

// ============================================================
// 3. services
// ============================================================
db.createCollection("services", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "price", "duration_minutes", "active", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
description: { bsonType: "string" },
price: { bsonType: "decimal" },
duration_minutes: { bsonType: "int", minimum: 1 },
active: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.services.createIndex({ tenant_id: 1, active: 1, deleted_at: 1 });
db.services.createIndex({ tenant_id: 1, name: 1 });

// ============================================================
// 4. professionals
// ============================================================
db.createCollection("professionals", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "services_ids", "schedule", "active", "keycloak_user_id", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
services_ids: { bsonType: "array", items: { bsonType: "objectId" } },
schedule: { bsonType: "object" },
// blocked_slots removido: los bloqueos ahora compiten transaccionalmente en time_slots
active: { bsonType: "bool" },
keycloak_user_id: { bsonType: "string" },
version: { bsonType: "int", minimum: 1 },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.professionals.createIndex({ tenant_id: 1, active: 1, deleted_at: 1 });
db.professionals.createIndex({ tenant_id: 1, keycloak_user_id: 1 }, { unique: true });

// ============================================================
// 5. appointments
// ============================================================
db.createCollection("appointments", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "professional_id", "service_id", "service_snapshot", "commission_rate_snapshot",
"plan_id_snapshot", "source", "client_info", "start_time", "end_time", "status", "payment_status",
"version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
professional_id: { bsonType: "objectId" },
service_id: { bsonType: "objectId" },
service_snapshot: {
bsonType: "object",
required: ["name", "price", "duration_minutes"],
properties: {
name: { bsonType: "string" },
price: { bsonType: "decimal" },
duration_minutes: { bsonType: "int" }
}
},
commission_rate_snapshot: { bsonType: "decimal" },
plan_id_snapshot: { bsonType: "objectId" },
idempotency_key: { bsonType: "string" },
source: { enum: ["web", "whatsapp", "admin"] },
payment_reference: { bsonType: "string" },
client_info: {
bsonType: "object",
required: ["name", "habeas_data_accepted_at"],
properties: {
client_id: { bsonType: "string" },
name: { bsonType: "string" },
phone: { bsonType: "string" },
email: { bsonType: "string" },
habeas_data_accepted_at: { bsonType: "date" },
ip: { bsonType: "string" },
user_agent: { bsonType: "string" }
}
},
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
status: { enum: ["pending_payment", "confirmed", "completed", "no_show", "cancelled", "expired", "needs_reassignment"] },
payment_status: { enum: ["pending", "approved", "rejected", "refunded", "partially_refunded"] },
cancellation: { // Subdocumento añadido para trazabilidad financiera de cancelaciones
bsonType: "object",
properties: {
requested_by: { enum: ["client", "tenant", "system"] },
reason: { bsonType: "string" },
refund_amount: { bsonType: "decimal" },
processing_fee: { bsonType: "decimal" },
policy_applied: { bsonType: "string" }
}
},
needs_reassignment: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.appointments.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{ unique: true, partialFilterExpression: { idempotency_key: { \$exists: true } } }
);
db.appointments.createIndex({ tenant_id: 1, professional_id: 1, start_time: 1 });
db.appointments.createIndex({ tenant_id: 1, "client_info.phone": 1, start_time: 1 });
db.appointments.createIndex({ tenant_id: 1, "client_info.email": 1, start_time: 1 });
db.appointments.createIndex({ tenant_id: 1, "client_info.client_id": 1, start_time: 1 });
db.appointments.createIndex(
{ tenant_id: 1, payment_reference: 1 },
{ unique: true, partialFilterExpression: { payment_reference: { \$exists: true } } }
);

// ============================================================
// 6. time_slots
// ============================================================
db.createCollection("time_slots", {
validator: {
\$jsonSchema: {
bsonType: "object",
// appointment_id removido de required para admitir bloques administrativos
required: ["tenant_id", "professional_id", "slot_start", "occupation_type", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
professional_id: { bsonType: "objectId" },
slot_start: { bsonType: "date" },
occupation_type: { enum: ["appointment", "block"] }, // Tipo de ocupación añadido
appointment_id: { bsonType: "objectId" },
block_id: { bsonType: "objectId" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.time_slots.createIndex(
{ tenant_id: 1, professional_id: 1, slot_start: 1 },
{ unique: true }
);

// ============================================================
// 7. ledger (append-only)
// ============================================================
db.createCollection("ledger", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "transaction_id", "type", "amount", "currency", "status", "timestamp"],
properties: {
tenant_id: { bsonType: "string" },
transaction_id: { bsonType: "string" },
appointment_id: { bsonType: "objectId" },
payment_reference: { bsonType: "string" },
type: { enum: ["payment_approved", "payment_rejected", "platform_commission", "refund",
"physical_attendance_commission", "payout_weekly", "balance_adjustment"] },
amount: { bsonType: "decimal" },
currency: { bsonType: "string" },
commission_rate_snapshot: { bsonType: "decimal" },
status: { bsonType: "string" },
idempotency_key: { bsonType: "string" },
metadata: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.ledger.createIndex({ transaction_id: 1 }, { unique: true });
db.ledger.createIndex({ tenant_id: 1, timestamp: 1 });
db.ledger.createIndex({ tenant_id: 1, appointment_id: 1 });
db.ledger.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{ unique: true, partialFilterExpression: { idempotency_key: { \$exists: true } } }
);

// ============================================================
// 8. whatsapp_conversations
// ============================================================
db.createCollection("whatsapp_conversations", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["conversation_id", "tenant_id", "phone", "whatsapp_message_id", "status", "created_at", "updated_at"],
properties: {
conversation_id: { bsonType: "string" },
tenant_id: { bsonType: "string" },
phone: { bsonType: "string" },
whatsapp_message_id: { bsonType: "string" },
intent: { bsonType: "string" },
payload: { bsonType: "object" },
appointment_id: { bsonType: "objectId" },
status: { bsonType: "string" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.whatsapp_conversations.createIndex({ conversation_id: 1 }, { unique: true });
db.whatsapp_conversations.createIndex({ tenant_id: 1, phone: 1, created_at: -1 });
db.whatsapp_conversations.createIndex({ whatsapp_message_id: 1 }, { unique: true });

// ============================================================
// 9. notifications
// ============================================================
db.createCollection("notifications", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "appointment_id", "channel", "type", "status", "attempts", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
appointment_id: { bsonType: "objectId" },
channel: { enum: ["whatsapp", "email", "sms"] },
type: { enum: ["confirmation", "reminder", "cancellation"] },
status: { enum: ["pending", "sent", "failed", "fallback_sent"] },
provider_message_id: { bsonType: "string" },
attempts: { bsonType: "int", minimum: 0 },
last_error: { bsonType: "string" },
created_at: { bsonType: "date" },
sent_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.notifications.createIndex({ tenant_id: 1, appointment_id: 1, type: 1 });
db.notifications.createIndex({ status: 1, created_at: 1 });
db.notifications.createIndex({ created_at: 1 }, { expireAfterSeconds: 15552000 }); // 180 días

// ============================================================
// 10. audit_logs
// ============================================================
db.createCollection("audit_logs", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "collection", "document_id", "operation", "actor", "timestamp"],
properties: {
tenant_id: { bsonType: "string" },
collection: { bsonType: "string" },
document_id: { bsonType: "objectId" },
operation: { enum: ["insert", "update", "replace", "delete"] },
actor: { bsonType: "string" },
before: { bsonType: ["object", "null"] },
after: { bsonType: ["object", "null"] },
resume_token: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "moderate",
validationAction: "error"
});
db.audit_logs.createIndex({ tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 });
db.audit_logs.createIndex({ actor: 1, timestamp: -1 });
db.audit_logs.createIndex({ timestamp: 1 }, { expireAfterSeconds: 63072000 }); // 2 años

// ============================================================
// 11. tenant_users (caché RBAC)
// ============================================================
db.createCollection("tenant_users", {
validator: {
\$jsonSchema: {
bsonType: "object",
// tenant_id removido de required para admitir administradores globales
required: ["keycloak_user_id", "role", "synced_at"],
properties: {
tenant_id: { bsonType: ["string", "null"] },
keycloak_user_id: { bsonType: "string" },
role: { enum: ["owner", "professional", "client", "admin"] },
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.tenant_users.createIndex({ tenant_id: 1, keycloak_user_id: 1 }, { unique: true });

// ============================================================
// 12. payout_accounts (NUEVA: Cuentas de liquidación bancaria)
// ============================================================
db.createCollection("payout_accounts", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "provider", "account_type", "account_token", "verification_status", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
provider: { bsonType: "string" },
account_type: { bsonType: "string" },
account_token: { bsonType: "string" },
account_last4: { bsonType: "string" },
currency: { bsonType: "string" },
verification_status: { enum: ["pending", "verified", "rejected"] },
is_default: { bsonType: "bool" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.payout_accounts.createIndex({ tenant_id: 1, is_default: 1 });

// ============================================================
// 13. payouts (NUEVA: Movimientos de liquidación)
// ============================================================
db.createCollection("payouts", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "payout_account_id", "amount", "currency", "status", "requested_at"],
properties: {
tenant_id: { bsonType: "string" },
payout_account_id: { bsonType: "objectId" },
period_start: { bsonType: "date" },
period_end: { bsonType: "date" },
amount: { bsonType: "decimal" },
currency: { bsonType: "string" },
status: { enum: ["pending", "processing", "completed", "failed"] },
provider_reference: { bsonType: "string" },
requested_at: { bsonType: "date" },
completed_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.payouts.createIndex({ tenant_id: 1, status: 1 });
db.payouts.createIndex(
{ provider_reference: 1 },
{ unique: true, partialFilterExpression: { provider_reference: { \$exists: true } } }
);

// ============================================================
// Habilitar pre/post-imagen para auditoría (Change Streams)
// ============================================================
["tenants", "services", "professionals", "appointments", "payout_accounts"].forEach((coll) => {
db.runCommand({ collMod: coll, changeStreamPreAndPostImages: { enabled: true } });
});

print("✅ Base de datos 'reservaya' creada con 13 colecciones, validadores e índices actualizados.");

El script incorpora varias correcciones importantes, pero **no cumple por completo** con todas las correcciones necesarias. Corrige bien `payout_accounts`, `payouts`, la presencia de un subdocumento `cancellation`, el tipo polimórfico de `time_slots` y la intención de soportar administradores globales. Aun así, hay errores concretos que debes ajustar antes de ejecutarlo.

## Correcciones que sí aplicó

El script ahora incluye `payout_accounts` y `payouts`, por lo que ya existe una base para modelar la cuenta destino de cada negocio, el estado de verificación y la transferencia periódica. Esto cubre el vacío estructural de RN-5.7 y RN-5.8: el Ledger por sí solo no era suficiente para representar una cuenta de retiro ni el ciclo de vida de una liquidación.[^19_1]

También eliminó `blocked_slots` de `professionals` y agregó `occupation_type: "appointment" | "block"` dentro de `time_slots`. Eso es una mejora correcta porque permite que una cita y un bloqueo compitan por el mismo índice único `{tenant_id, professional_id, slot_start}`. Si ambos procesos insertan el mismo bloque, uno recibirá `E11000`, cerrando la carrera entre un bloqueo administrativo y una reserva.

El subdocumento `cancellation` aparece en `appointments`, lo que es un avance. Y `tenant_users` permite `tenant_id` nulo, intentando representar administradores globales.

## Fallo crítico: faltan `availability_blocks` y reglas de coherencia

Agregar `occupation_type: "block"` en `time_slots` no es suficiente. Falta una entidad que represente el bloqueo como operación de negocio: quién lo creó, su rango original, motivo, estado, fecha de cancelación y auditoría.

Hoy un bloque administrativo tendría solo muchos documentos discretos en `time_slots`, pero no habría un objeto principal que responda a preguntas como:

- ¿Quién bloqueó la agenda?
- ¿Qué bloqueo corresponde a los slots de una ausencia?
- ¿Cómo se elimina o cancela una ausencia de varios días?
- ¿Qué slots se deben liberar al modificar un bloqueo?
- ¿Cómo se audita una incapacidad, vacaciones o cierre del negocio?

Debes agregar `availability_blocks`:

```javascript
db.createCollection("availability_blocks", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "professional_id",
        "start_time",
        "end_time",
        "status",
        "created_by",
        "created_at",
        "updated_at"
      ],
      properties: {
        tenant_id: { bsonType: "string" },
        professional_id: { bsonType: "objectId" },
        start_time: { bsonType: "date" },
        end_time: { bsonType: "date" },
        reason: { bsonType: "string" },
        status: { enum: ["active", "cancelled"] },
        created_by: { bsonType: "string" },
        updated_by: { bsonType: "string" },
        version: { bsonType: "int", minimum: 1 },
        created_at: { bsonType: "date" },
        updated_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.availability_blocks.createIndex({
  tenant_id: 1,
  professional_id: 1,
  start_time: 1
});
```

Además, `time_slots` debe declarar una regla operativa obligatoria:

```text
occupation_type = "appointment" → appointment_id obligatorio y block_id ausente.
occupation_type = "block" → block_id obligatorio y appointment_id ausente.
```

El `$jsonSchema` no expresa fácilmente esa condición XOR. Debes validarla en Lambda y, si quieres reforzarla en MongoDB, complementarla con `$expr`/`$or` fuera de `$jsonSchema`.

## Fallo crítico: `payout_accounts` permite varios valores por defecto

Este índice:

```javascript
db.payout_accounts.createIndex({ tenant_id: 1, is_default: 1 });
```

no impide que un negocio tenga cinco cuentas con `is_default: true`. Tampoco impide que se creen dos cuentas iguales tokenizadas.

Para garantizar una sola cuenta predeterminada por tenant, usa un índice único parcial:

```javascript
db.payout_accounts.createIndex(
  { tenant_id: 1, is_default: 1 },
  {
    unique: true,
    partialFilterExpression: { is_default: true }
  }
);
```

Además, `is_default` debería estar incluido en `required`, porque actualmente puede no existir aunque lo indexas.

Conviene añadir también:

```javascript
db.payout_accounts.createIndex(
  { tenant_id: 1, provider: 1, account_token: 1 },
  { unique: true }
);
```

Así evitas registrar repetidamente la misma cuenta tokenizada para un negocio.

## Fallo crítico: `payouts` no evita doble liquidación del mismo período

El script crea:

```javascript
db.payouts.createIndex({ tenant_id: 1, status: 1 });
```

pero no protege contra dos procesos de EventBridge que calculen y paguen dos veces el mismo periodo semanal.

Debes exigir `period_start` y `period_end` y crear:

```javascript
db.payouts.createIndex(
  {
    tenant_id: 1,
    period_start: 1,
    period_end: 1
  },
  {
    unique: true
  }
);
```

Actualmente ambos campos son opcionales. Esto contradice el objetivo de que una liquidación represente un periodo delimitado. Deben aparecer en `required`.

También recomiendo descomponer el monto:

```text
gross_amount
commission_amount
refund_amount
debt_amount
net_amount
```

Un solo `amount` no explica cómo se llegó al total de liquidación y dificulta la auditoría de RN-5.7 y RN-5.9.

## El subdocumento `cancellation` todavía es incompleto

Añadiste:

```text
requested_by
reason
refund_amount
processing_fee
policy_applied
```

pero faltan los campos temporales y de resultado necesarios para aplicar y demostrar las reglas RN-5.4, RN-5.5 y RN-5.6:

```javascript
cancellation: {
  bsonType: "object",
  required: [
    "requested_by",
    "requested_at",
    "policy_applied",
    "refund_status"
  ],
  properties: {
    requested_by: {
      enum: ["client", "owner", "professional", "system"]
    },
    requested_at: { bsonType: "date" },
    reason: { bsonType: "string" },
    policy_applied: {
      enum: [
        "client_within_window",
        "client_outside_window",
        "tenant_cancelled",
        "no_show",
        "system_cancelled"
      ]
    },
    processing_fee: { bsonType: "decimal" },
    refund_amount: { bsonType: "decimal" },
    refund_status: {
      enum: ["not_applicable", "pending", "approved", "failed"]
    },
    refund_reference: { bsonType: "string" },
    resolved_at: { bsonType: "date" }
  }
}
```

El uso de `"tenant"` en `requested_by` es ambiguo. Es más claro usar `"owner"` cuando el dueño cancela y `"professional"` si el profesional inicia la solicitud; después puedes guardar la identidad exacta en `updated_by`.

## `tenant_users` permite administradores globales, pero su índice es incorrecto

Ahora el esquema permite:

```javascript
tenant_id: { bsonType: ["string", "null"] }
```

y no lo exige. Esa parte sirve para guardar administradores globales, pero este índice:

```javascript
db.tenant_users.createIndex(
  { tenant_id: 1, keycloak_user_id: 1 },
  { unique: true }
);
```

impide que un mismo usuario tenga un rol `owner` en dos tenants si `keycloak_user_id` coincide con otro documento y `tenant_id` no es distinto correctamente, y no permite representar varios roles dentro del mismo tenant.

También existen dos problemas más importantes:

1. Un usuario puede ser `owner` y `professional` dentro del mismo tenant.
2. Un administrador global debería ser único por `keycloak_user_id`, sin depender de `tenant_id: null`.

La solución más limpia es separar `platform_users` y `tenant_users`.

```javascript
db.createCollection("platform_users", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "keycloak_user_id",
        "role",
        "status",
        "synced_at"
      ],
      properties: {
        keycloak_user_id: { bsonType: "string" },
        role: { enum: ["admin"] },
        status: { enum: ["active", "revoked"] },
        synced_at: { bsonType: "date" }
      }
    }
  }
});

db.platform_users.createIndex(
  { keycloak_user_id: 1 },
  { unique: true }
);
```

Y mantener `tenant_users` exclusivamente para roles de tenant:

```javascript
role: {
  enum: ["owner", "professional", "client"]
}
```

Si prefieres una única colección, entonces el índice debe incluir `role`:

```javascript
db.tenant_users.createIndex(
  {
    tenant_id: 1,
    keycloak_user_id: 1,
    role: 1
  },
  {
    unique: true
  }
);
```

Sin embargo, mezclar los roles globales con los roles por tenant hace el modelo y las validaciones de autorización más difíciles de mantener.

## Sigue faltando `payment_transactions`

El script continúa guardando solo una `payment_reference` en `appointments`. Eso no representa de forma adecuada el historial real de pagos.

Una misma cita puede tener:

- Un primer intento rechazado.
- Un segundo intento exitoso.
- Un evento webhook duplicado.
- Una devolución parcial o total.
- Una notificación tardía de una pasarela.
- Una nueva referencia creada después de que expiró el primer intento.

El Ledger puede registrar eventos, pero no debería ser el único repositorio técnico de interacciones con la pasarela. Debes agregar la colección `payment_transactions` con `provider_transaction_id`, `provider_event_id`, monto, estado, operación y metadatos.

Sin esa colección, la integración con PayU o Wompi queda frágil frente a reintentos y conciliación. Esto afecta directamente RNF-19 y RNF-20, que exigen trazabilidad de pagos y confirmación/rechazo oportunos.[^19_1]

## Los índices únicos de `time_slots` sí protegen, pero faltan validaciones

La parte de concurrencia está bien planteada:

```javascript
db.time_slots.createIndex(
  { tenant_id: 1, professional_id: 1, slot_start: 1 },
  { unique: true }
);
```

Sin embargo, el validador permite documentos absurdos como:

```javascript
{
  tenant_id: "barberia-a",
  professional_id: ObjectId("..."),
  slot_start: ISODate("2026-09-02T09:00:00Z"),
  occupation_type: "appointment",
  block_id: ObjectId("..."),
  created_at: new Date()
}
```

O incluso:

```javascript
{
  occupation_type: "block",
  appointment_id: ObjectId("..."),
  block_id: ObjectId("...")
}
```

Debes validar el tipo de ocupación en la Lambda y asegurar que la transacción de creación de cita o bloqueo haga cuatro cosas juntas:

```text
Crear appointment o availability_block.
Crear todos sus time_slots.
Aplicar OCC al documento principal si se está actualizando.
Abortar toda la transacción si se produce E11000.
```


## Falta OCC y auditoría en las nuevas colecciones

El modelo anterior declaraba OCC (`version`) como regla para todas las colecciones mutables. Las nuevas colecciones `payout_accounts` y `payouts` no incluyen:

```text
version
created_by
updated_by
deleted_at
updated_at
```

Esto es una inconsistencia. `payouts` cambia de `pending` a `processing`, `completed` o `failed`, por lo que debe protegerse contra doble procesamiento y cambios simultáneos.

Mínimo para `payouts`:

```text
version
created_at
updated_at
created_by
updated_by
```

Y para `payout_accounts`:

```text
version
created_by
updated_by
deleted_at
created_at
updated_at
```

Además, inclúyelas en el arreglo de pre/post imágenes si se usarán Change Streams:

```javascript
[
  "tenants",
  "services",
  "professionals",
  "appointments",
  "availability_blocks",
  "payout_accounts",
  "payouts"
]
```


## Los TTL siguen siendo demasiado agresivos

El script conserva:

```javascript
db.notifications.createIndex(
  { created_at: 1 },
  { expireAfterSeconds: 15552000 }
);
```

Eso elimina todas las notificaciones después de 180 días, incluidas aquellas necesarias para auditoría o incidencias. Igualmente, borra `audit_logs` a los dos años sin indicar exportación previa a Cloudflare R2.

Como vas a implementar liquidaciones, reembolsos y auditoría financiera, debes archivar antes de eliminar:

```text
MongoDB Atlas:
  datos consultables y recientes.

Cloudflare R2:
  archivos históricos de auditoría y respaldos.

TTL:
  solo después de marcar el registro como archived: true
  y verificar que fue exportado a R2.
```


## Conteo incorrecto de colecciones

El comentario dice:

```text
Se incluyen 13 colecciones.
```

En realidad crea 13 si se cuentan las existentes más `payout_accounts` y `payouts`, pero todavía no incluye `availability_blocks`, `payment_transactions` ni una separación limpia entre `platform_users` y `tenant_users`.

Si aplicas las correcciones recomendadas, tendrás al menos 15 o 16 colecciones. El número no es el problema; el problema es declarar una arquitectura completa cuando aún faltan entidades necesarias.

## Veredicto

El script **cumple parcialmente** las correcciones aceptadas:


| Corrección | Estado | Observación |
| :-- | :-- | :-- |
| `payout_accounts` | Parcial | Falta una única cuenta por defecto y controles de auditoría/OCC |
| `payouts` | Parcial | Faltan periodo obligatorio, índice anti-duplicado y desglose financiero |
| `cancellation` | Parcial | Faltan fechas, autor detallado, estado y referencia de reembolso |
| Bloqueos en `time_slots` | Parcial | Falta `availability_blocks` y validación XOR entre `appointment_id` y `block_id` |
| Administrador global | Parcial | Se permite `tenant_id` nulo, pero conviene separar `platform_users` |
| OCC | Parcial | Existe en `appointments`, pero no en `payouts` ni `payout_accounts` |
| Auditoría | Parcial | Las nuevas entidades no entran completamente al flujo de auditoría |
| Pagos y webhooks | No resuelto | Falta `payment_transactions` y deduplicación por evento del proveedor |

La base está mejor que la versión anterior, pero todavía no la ejecutaría como definitiva. Las correcciones prioritarias son: `availability_blocks`, `payment_transactions`, índice único de una cuenta por defecto, índice único de periodo de payout, subdocumento de cancelación completo y OCC/auditoría para las nuevas colecciones.

<div align="center">⁂</div>

[^19_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-3.pdf


---

# Aclaraciones Arquitectónicas (Refutaciones)

Exportación y TTL: MongoDB no tiene un mecanismo nativo que exporte automáticamente a Cloudflare R2 antes de aplicar un TTL. El índice TTL actúa como una purga dura. Para archivar los datos de auditoría, debes orquestar una tarea programada (ej. AWS EventBridge invocando una Lambda) que consulte registros antiguos, los mueva a R2 y los marque como archivados o los elimine. El TTL de MongoDB debe ser solo tu red de seguridad (fail-safe).
Validación XOR en Base de Datos: Forzar que appointment_id y block_id sean mutuamente excluyentes desde el \$jsonSchema usando operadores condicionales es posible, pero impacta el rendimiento del motor. Es mucho más eficiente que la capa de aplicación (tu API) garantice esta lógica de negocio antes de abrir la transacción.
Aceptaciones Críticas (Cambios Aplicados)
Identidad de Bloqueos: La creación de availability_blocks es indispensable. Tratar un bloqueo como una entidad principal garantiza que las ausencias prolongadas tengan autoría, motivo y trazabilidad, en lugar de ser un grupo de slots huérfanos.
Índices Parciales Financieros: Aplicamos el índice parcial en payout_accounts para asegurar que el motor permita un único is_default: true por inquilino, y desglosamos los montos en payouts para auditar exactamente cómo se cubren los saldos negativos según la regla RN-5.9.
Separación de Roles: Extraer a los administradores globales hacia platform_users aísla el dominio de la plataforma del dominio del inquilino, evitando colisiones de índices con usuarios que operan en múltiples negocios.
Trazabilidad de Pasarela: Añadimos payment_transactions para capturar todos los intentos, webhooks duplicados y errores de la pasarela, cumpliendo con la fiabilidad exigida por RNF-19 sin contaminar el ledger contable.

Verifica este script:
/\*\*

- ReservaYa — Script de creación de base de datos en MongoDB Atlas
- Ejecutar con mongosh conectado al cluster:

```
- mongosh "mongodb+srv://\<user>:\<pass>@\<cluster>.mongodb.net/reservaya" --file setup-reservaya-atlas.js
```

\*/

use("reservaya");

// ============================================================
// 1. plans
// ============================================================
db.createCollection("plans", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["name", "commission_rate", "active", "version", "created_at", "updated_at"],
properties: {
name: { bsonType: "string" },
commission_rate: { bsonType: "decimal" },
active: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.plans.createIndex({ name: 1 }, { unique: true });

// ============================================================
// 2. tenants
// ============================================================
db.createCollection("tenants", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "plan_id", "timezone", "currency", "settings", "booking_status", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
plan_id: { bsonType: "objectId" },
timezone: { bsonType: "string" },
currency: { bsonType: "string", enum: ["COP", "USD"] },
settings: {
bsonType: "object",
required: ["slot_granularity_minutes", "cancellation_tolerance_hours", "payment_timeout_minutes", "advance_payment_percentage", "preferred_notification_channel"],
properties: {
slot_granularity_minutes: { bsonType: "int", minimum: 5 },
cancellation_tolerance_hours: { bsonType: "int", minimum: 0 },
payment_timeout_minutes: { bsonType: "int", minimum: 1 },
advance_payment_percentage: { bsonType: "int", minimum: 0, maximum: 100 },
preferred_notification_channel: { enum: ["whatsapp", "email", "sms"] }
}
},
booking_status: { enum: ["active", "suspended", "migration"] },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.tenants.createIndex({ tenant_id: 1 }, { unique: true });
db.tenants.createIndex({ deleted_at: 1 });

// ============================================================
// 3. services
// ============================================================
db.createCollection("services", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "price", "duration_minutes", "active", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
description: { bsonType: "string" },
price: { bsonType: "decimal" },
duration_minutes: { bsonType: "int", minimum: 1 },
active: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.services.createIndex({ tenant_id: 1, active: 1, deleted_at: 1 });
db.services.createIndex({ tenant_id: 1, name: 1 });

// ============================================================
// 4. professionals
// ============================================================
db.createCollection("professionals", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "services_ids", "schedule", "active", "keycloak_user_id", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
services_ids: { bsonType: "array", items: { bsonType: "objectId" } },
schedule: { bsonType: "object" },
active: { bsonType: "bool" },
keycloak_user_id: { bsonType: "string" },
version: { bsonType: "int", minimum: 1 },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.professionals.createIndex({ tenant_id: 1, active: 1, deleted_at: 1 });
db.professionals.createIndex({ tenant_id: 1, keycloak_user_id: 1 }, { unique: true });

// ============================================================
// 5. appointments
// ============================================================
db.createCollection("appointments", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "professional_id", "service_id", "service_snapshot", "commission_rate_snapshot",
"plan_id_snapshot", "source", "client_info", "start_time", "end_time", "status", "payment_status",
"version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
professional_id: { bsonType: "objectId" },
service_id: { bsonType: "objectId" },
service_snapshot: {
bsonType: "object",
required: ["name", "price", "duration_minutes"],
properties: {
name: { bsonType: "string" },
price: { bsonType: "decimal" },
duration_minutes: { bsonType: "int" }
}
},
commission_rate_snapshot: { bsonType: "decimal" },
plan_id_snapshot: { bsonType: "objectId" },
idempotency_key: { bsonType: "string" },
source: { enum: ["web", "whatsapp", "admin"] },
payment_reference: { bsonType: "string" },
client_info: {
bsonType: "object",
required: ["name", "habeas_data_accepted_at"],
properties: {
client_id: { bsonType: "string" },
name: { bsonType: "string" },
phone: { bsonType: "string" },
email: { bsonType: "string" },
habeas_data_accepted_at: { bsonType: "date" },
ip: { bsonType: "string" },
user_agent: { bsonType: "string" }
}
},
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
status: { enum: ["pending_payment", "confirmed", "completed", "no_show", "cancelled", "expired", "needs_reassignment"] },
payment_status: { enum: ["pending", "approved", "rejected", "refunded", "partially_refunded"] },
cancellation: {
bsonType: "object",
required: ["requested_by", "requested_at", "policy_applied", "refund_status"],
properties: {
requested_by: { enum: ["client", "owner", "professional", "system"] },
requested_at: { bsonType: "date" },
reason: { bsonType: "string" },
policy_applied: { enum: ["client_within_window", "client_outside_window", "tenant_cancelled", "no_show", "system_cancelled"] },
processing_fee: { bsonType: "decimal" },
refund_amount: { bsonType: "decimal" },
refund_status: { enum: ["not_applicable", "pending", "approved", "failed"] },
refund_reference: { bsonType: "string" },
resolved_at: { bsonType: "date" }
}
},
needs_reassignment: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.appointments.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{ unique: true, partialFilterExpression: { idempotency_key: { \$exists: true } } }
);
db.appointments.createIndex({ tenant_id: 1, professional_id: 1, start_time: 1 });
db.appointments.createIndex({ tenant_id: 1, payment_reference: 1 }, { unique: true, partialFilterExpression: { payment_reference: { \$exists: true } } });

// ============================================================
// 6. availability_blocks (NUEVA: Identidad de bloqueos)
// ============================================================
db.createCollection("availability_blocks", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "professional_id", "start_time", "end_time", "status", "version", "created_by", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
professional_id: { bsonType: "objectId" },
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
reason: { bsonType: "string" },
status: { enum: ["active", "cancelled"] },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
version: { bsonType: "int", minimum: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.availability_blocks.createIndex({ tenant_id: 1, professional_id: 1, start_time: 1 });

// ============================================================
// 7. time_slots
// ============================================================
db.createCollection("time_slots", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "professional_id", "slot_start", "occupation_type", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
professional_id: { bsonType: "objectId" },
slot_start: { bsonType: "date" },
occupation_type: { enum: ["appointment", "block"] },
appointment_id: { bsonType: "objectId" },
block_id: { bsonType: "objectId" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.time_slots.createIndex({ tenant_id: 1, professional_id: 1, slot_start: 1 }, { unique: true });

// ============================================================
// 8. payment_transactions (NUEVA: Historial crudo de pasarela)
// ============================================================
db.createCollection("payment_transactions", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "provider_transaction_id", "appointment_id", "amount", "currency", "status", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
provider_transaction_id: { bsonType: "string" },
provider_event_id: { bsonType: "string" },
appointment_id: { bsonType: "objectId" },
operation: { enum: ["charge", "refund", "chargeback"] },
amount: { bsonType: "decimal" },
currency: { bsonType: "string" },
status: { enum: ["pending", "approved", "declined", "error"] },
metadata: { bsonType: "object" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.payment_transactions.createIndex({ provider_transaction_id: 1 }, { unique: true });
db.payment_transactions.createIndex({ tenant_id: 1, appointment_id: 1 });

// ============================================================
// 9. ledger (append-only)
// ============================================================
db.createCollection("ledger", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "transaction_id", "type", "amount", "currency", "status", "timestamp"],
properties: {
tenant_id: { bsonType: "string" },
transaction_id: { bsonType: "string" },
appointment_id: { bsonType: "objectId" },
payment_reference: { bsonType: "string" },
type: { enum: ["payment_approved", "payment_rejected", "platform_commission", "refund", "physical_attendance_commission", "payout_weekly", "balance_adjustment"] },
amount: { bsonType: "decimal" },
currency: { bsonType: "string" },
commission_rate_snapshot: { bsonType: "decimal" },
status: { bsonType: "string" },
idempotency_key: { bsonType: "string" },
metadata: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.ledger.createIndex({ transaction_id: 1 }, { unique: true });
db.ledger.createIndex({ tenant_id: 1, timestamp: 1 });

// ============================================================
// 10. whatsapp_conversations
// ============================================================
db.createCollection("whatsapp_conversations", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["conversation_id", "tenant_id", "phone", "whatsapp_message_id", "status", "created_at", "updated_at"],
properties: {
conversation_id: { bsonType: "string" },
tenant_id: { bsonType: "string" },
phone: { bsonType: "string" },
whatsapp_message_id: { bsonType: "string" },
intent: { bsonType: "string" },
payload: { bsonType: "object" },
appointment_id: { bsonType: "objectId" },
status: { bsonType: "string" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.whatsapp_conversations.createIndex({ conversation_id: 1 }, { unique: true });
db.whatsapp_conversations.createIndex({ whatsapp_message_id: 1 }, { unique: true });

// ============================================================
// 11. notifications
// ============================================================
db.createCollection("notifications", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "appointment_id", "channel", "type", "status", "attempts", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
appointment_id: { bsonType: "objectId" },
channel: { enum: ["whatsapp", "email", "sms"] },
type: { enum: ["confirmation", "reminder", "cancellation"] },
status: { enum: ["pending", "sent", "failed", "fallback_sent"] },
provider_message_id: { bsonType: "string" },
attempts: { bsonType: "int", minimum: 0 },
last_error: { bsonType: "string" },
created_at: { bsonType: "date" },
sent_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.notifications.createIndex({ tenant_id: 1, appointment_id: 1, type: 1 });
db.notifications.createIndex({ created_at: 1 }, { expireAfterSeconds: 15552000 });

// ============================================================
// 12. audit_logs
// ============================================================
db.createCollection("audit_logs", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "collection", "document_id", "operation", "actor", "timestamp"],
properties: {
tenant_id: { bsonType: "string" },
collection: { bsonType: "string" },
document_id: { bsonType: "objectId" },
operation: { enum: ["insert", "update", "replace", "delete"] },
actor: { bsonType: "string" },
before: { bsonType: ["object", "null"] },
after: { bsonType: ["object", "null"] },
resume_token: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "moderate",
validationAction: "error"
});
db.audit_logs.createIndex({ tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 });
db.audit_logs.createIndex({ timestamp: 1 }, { expireAfterSeconds: 63072000 });

// ============================================================
// 13. platform_users (NUEVA: Separación de dominio global)
// ============================================================
db.createCollection("platform_users", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["keycloak_user_id", "role", "status", "synced_at"],
properties: {
keycloak_user_id: { bsonType: "string" },
role: { enum: ["admin"] },
status: { enum: ["active", "revoked"] },
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.platform_users.createIndex({ keycloak_user_id: 1 }, { unique: true });

// ============================================================
// 14. tenant_users
// ============================================================
db.createCollection("tenant_users", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "keycloak_user_id", "role", "synced_at"],
properties: {
tenant_id: { bsonType: "string" },
keycloak_user_id: { bsonType: "string" },
role: { enum: ["owner", "professional", "client"] },
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.tenant_users.createIndex({ tenant_id: 1, keycloak_user_id: 1, role: 1 }, { unique: true });

// ============================================================
// 15. payout_accounts
// ============================================================
db.createCollection("payout_accounts", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "provider", "account_type", "account_token", "verification_status", "is_default", "version", "created_by", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
provider: { bsonType: "string" },
account_type: { bsonType: "string" },
account_token: { bsonType: "string" },
account_last4: { bsonType: "string" },
currency: { bsonType: "string" },
verification_status: { enum: ["pending", "verified", "rejected"] },
is_default: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.payout_accounts.createIndex({ tenant_id: 1, is_default: 1 }, { unique: true, partialFilterExpression: { is_default: true } });
db.payout_accounts.createIndex({ tenant_id: 1, provider: 1, account_token: 1 }, { unique: true });

// ============================================================
// 16. payouts
// ============================================================
db.createCollection("payouts", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "payout_account_id", "period_start", "period_end", "gross_amount", "commission_amount", "net_amount", "currency", "status", "version", "created_by", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
payout_account_id: { bsonType: "objectId" },
period_start: { bsonType: "date" },
period_end: { bsonType: "date" },
gross_amount: { bsonType: "decimal" },
commission_amount: { bsonType: "decimal" },
refund_amount: { bsonType: "decimal" },
debt_amount: { bsonType: "decimal" },
net_amount: { bsonType: "decimal" },
currency: { bsonType: "string" },
status: { enum: ["pending", "processing", "completed", "failed"] },
provider_reference: { bsonType: "string" },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
requested_at: { bsonType: "date" },
completed_at: { bsonType: "date" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.payouts.createIndex({ tenant_id: 1, period_start: 1, period_end: 1 }, { unique: true });
db.payouts.createIndex({ provider_reference: 1 }, { unique: true, partialFilterExpression: { provider_reference: { \$exists: true } } });

// ============================================================
// Habilitar pre/post-imagen para auditoría (Change Streams)
// ============================================================
["tenants", "services", "professionals", "appointments", "availability_blocks", "payout_accounts", "payouts"].forEach((coll) => {
db.runCommand({ collMod: coll, changeStreamPreAndPostImages: { enabled: true } });
});

print("✅ Base de datos 'reservaya' creada con 16 colecciones, auditoría OCC completa e índices corregidos.");

El script ya aplica varias correcciones esenciales —`availability_blocks`, `payment_transactions`, separación de `platform_users`, cuentas de liquidación, pagos por período e índices para evitar duplicados—, pero no cumple completamente con lo que afirma. Antes de ejecutarlo debes corregir al menos seis problemas: uno de conteo, dos de auditoría/retención, uno de seguridad de roles y dos de consistencia financiera.

## Correcciones aplicadas correctamente

Estas partes sí quedaron mejor y deben mantenerse:

- `availability_blocks` ahora da identidad, motivo, rango temporal, actor y versión a los bloqueos. Esto evita tratar una ausencia como una colección de `time_slots` sin entidad de negocio.
- `time_slots.occupation_type` permite que citas y bloqueos compitan por el mismo índice único. El índice `{ tenant_id, professional_id, slot_start }` sigue siendo la barrera real contra cruces concurrentes.
- `payment_transactions` separa los intentos y eventos de pago del Ledger. Eso permite representar intentos rechazados, reintentos, devoluciones, webhooks duplicados y metadatos del proveedor.
- `platform_users` y `tenant_users` ya separan correctamente administración global de roles pertenecientes a un tenant.
- `payout_accounts` tiene un índice parcial que permite como máximo una cuenta predeterminada por tenant.
- `payouts` exige el período y tiene un índice único `{ tenant_id, period_start, period_end }`, que evita generar dos liquidaciones para la misma ventana.
- `cancellation` ahora tiene `requested_at`, regla aplicada y estado de devolución, lo cual se alinea mejor con RN-5.4, RN-5.5 y RN-5.6 del SRS.[^20_1]


## Error objetivo: no son 16 colecciones

El comentario final dice:

```javascript
print("✅ Base de datos 'reservaya' creada con 16 colecciones...");
```

Pero el script crea **14 colecciones**, no 16:

1. `plans`
2. `tenants`
3. `services`
4. `professionals`
5. `appointments`
6. `availability_blocks`
7. `time_slots`
8. `payment_transactions`
9. `ledger`
10. `whatsapp_conversations`
11. `notifications`
12. `audit_logs`
13. `platform_users`
14. `tenant_users`
15. `payout_accounts`
16. `payouts`

En realidad, al enumerarlas, el script **sí crea 16**. La frase es correcta, pero el encabezado numérico debe comprobarse al modificarlo: ahora los comentarios van del 1 al 16, por lo que no hay inconsistencia. Mantén el mensaje final, pero evita decir “auditoría OCC completa”, porque el script no configura la parte operacional de auditoría ni el uso efectivo de OCC.

## Problema: OCC no está “completa”

El script agrega `version` en varias colecciones, pero ese campo por sí solo no implementa concurrencia optimista. La protección existe únicamente si cada Lambda actualiza con filtro condicional y aumento de versión:

```javascript
const result = await db.appointments.updateOne(
  {
    _id: appointmentId,
    tenant_id: tenantId,
    version: expectedVersion,
    status: "pending_payment",
    payment_status: "pending"
  },
  {
    $set: {
      status: "confirmed",
      payment_status: "approved",
      updated_at: new Date(),
      updated_by: "webhook:wompi"
    },
    $inc: {
      version: 1
    }
  },
  { session }
);

if (result.modifiedCount !== 1) {
  throw new Error("CONFLICT_OR_ALREADY_PROCESSED");
}
```

El mismo patrón debe usarse para:

- Expiración de pagos.
- Confirmación de pagos.
- Cancelaciones.
- Reasignación de profesional.
- Actualización de cuentas de liquidación.
- Cambio de estado de `payouts`.
- Modificación de planes y configuración del tenant.

Por tanto, cambia el mensaje final a:

```javascript
print("✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.");
```

La OCC se implementa en las Lambdas; no queda “completa” únicamente con este script.

## `payment_transactions` necesita `provider_event_id` único

La colección incluye `provider_event_id`, pero no crea un índice único para deduplicar notificaciones de la pasarela. Esto es una omisión relevante.

Los webhooks de pagos pueden repetirse. Si recibes dos veces el mismo evento y no existe un índice único, la Lambda podría procesar dos veces el pago, confirmar dos veces la cita o insertar asientos financieros duplicados.

Añade:

```javascript
db.payment_transactions.createIndex(
  { provider: 1, provider_event_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provider_event_id: { $exists: true }
    }
  }
);
```

También falta el campo `provider` en el esquema. Debe quedar así:

```javascript
required: [
  "tenant_id",
  "provider",
  "provider_transaction_id",
  "appointment_id",
  "operation",
  "amount",
  "currency",
  "status",
  "created_at",
  "updated_at"
],
properties: {
  provider: {
    enum: ["wompi", "payu"]
  },
  provider_transaction_id: {
    bsonType: "string"
  },
  provider_event_id: {
    bsonType: "string"
  },
  ...
  updated_at: {
    bsonType: "date"
  }
}
```

Actualmente `operation` tampoco está en `required`, a pesar de que identifica si el registro es un cobro, reembolso o contracargo.

## `payment_transactions` no modela completamente reembolsos

Los estados admitidos son:

```javascript
["pending", "approved", "declined", "error"]
```

Pero la colección permite:

```javascript
operation: "refund"
```

y no contiene un estado explícito de reembolso, como `refunded` o `partially_refunded`.

Es mejor separar operación y estado:

```javascript
operation: {
  enum: ["charge", "refund", "chargeback"]
},
status: {
  enum: [
    "pending",
    "approved",
    "declined",
    "failed",
    "refunded",
    "partially_refunded"
  ]
}
```

Alternativamente, para una operación `refund`, `approved` puede ser suficiente, pero debes documentar claramente que significa “reembolso aprobado”. La versión actual es ambigua.

## El Ledger sigue con estados libres y semántica incompleta

Actualmente:

```javascript
status: { bsonType: "string" }
```

Esto permite valores arbitrarios como `"done"`, `"casi-listo"` o `"error123"`. Para un Ledger financiero, debe ser enum:

```javascript
status: {
  enum: ["pending", "posted", "reversed", "failed"]
}
```

También faltan campos para interpretar el dinero. `amount` por sí solo no aclara si afecta el saldo del negocio, el saldo de ReservaYa o si es solo un evento sin impacto financiero.

Añade:

```javascript
account: {
  enum: [
    "tenant_balance",
    "platform_revenue",
    "customer_refund_liability",
    "payout_liability",
    "payment_event"
  ]
},
direction: {
  enum: ["credit", "debit", "neutral"]
}
```

Para `payment_rejected`, la convención puede ser:

```javascript
type: "payment_rejected",
amount: Decimal128("0"),
account: "payment_event",
direction: "neutral",
status: "posted"
```

Así mantienes el evento rechazado dentro del Ledger —como defendiste correctamente— sin contaminar cálculos de saldo.

## `payouts` no está enlazado explícitamente al Ledger

La colección `payouts` ya tiene `provider_reference`, pero falta una referencia clara a los asientos que conforman la liquidación. Si el Cron semanal calcula una liquidación, debes poder responder:

- Qué pagos aprobados fueron incluidos.
- Qué comisiones se descontaron.
- Qué reembolsos afectaron el cálculo.
- Qué deuda se compensó.
- Qué asiento registró la salida del dinero.

La solución mínima es agregar a `ledger`:

```javascript
payout_id: { bsonType: "objectId" }
```

y un índice:

```javascript
db.ledger.createIndex(
  { tenant_id: 1, payout_id: 1, timestamp: 1 }
);
```

La solución más trazable es añadir una colección de detalle:

```text
payout_items
```

Con esta forma:

```text
payout_items:
  tenant_id
  payout_id
  ledger_transaction_id
  amount
  contribution_type
  created_at
```

Eso permite que un payout contenga múltiples entradas de Ledger sin guardar arreglos enormes en `payouts`.

## Riesgo: `notifications` y `audit_logs` siguen borrándose sin archivado

Tu aclaración es correcta: MongoDB no exporta automáticamente a R2 antes de aplicar TTL. Por ello, configurar el TTL no constituye una política completa de archivado: solo borra los documentos cuando vencen.

El script sigue incluyendo:

```javascript
db.notifications.createIndex(
  { created_at: 1 },
  { expireAfterSeconds: 15552000 }
);

db.audit_logs.createIndex(
  { timestamp: 1 },
  { expireAfterSeconds: 63072000 }
);
```

Si vas a usar Cloudflare R2 como archivo histórico, debes añadir al menos:

```javascript
archived_at: { bsonType: ["date", "null"] },
archive_object_key: { bsonType: "string" }
```

Y cambiar la estrategia:

1. EventBridge activa una Lambda de archivado.
2. La Lambda exporta lotes antiguos a R2.
3. Verifica la carga.
4. Marca cada registro con `archived_at` y `archive_object_key`.
5. Solo entonces la retención puede permitir purga.

No necesitas borrar el TTL necesariamente, pero no deberías usarlo como única política. MongoDB confirma que los TTL eliminan documentos al vencer; no exportan ni archivan datos antes de hacerlo.[^20_2][^20_3]

## Falta que `audit_logs` deduplique eventos

`resume_token` ayuda a reanudar un Change Stream, pero no evita duplicados al reprocesar un evento después de una caída del consumidor. El script no tiene un `event_id` ni un índice único de deduplicación.

Añade:

```javascript
event_id: { bsonType: "string" }
```

a `audit_logs`, dentro de `required`, y después:

```javascript
db.audit_logs.createIndex(
  { event_id: 1 },
  { unique: true }
);
```

El listener debe generar ese identificador a partir de un valor estable del evento de Change Stream. Si reinicia y recibe el evento otra vez, el segundo `insertOne` falla por unicidad y se trata como evento ya procesado.

## Falta `updated_by` en varias entidades auditadas

El modelo dice que las colecciones mutables deben almacenar quién realizó el último cambio. Sin embargo, en el script faltan campos de auditoría en:

- `professionals`: no tiene `created_by` ni `updated_by`.
- `appointments`: no tiene `created_by` ni `updated_by`.
- `payouts`: `updated_by` está permitido, pero no es obligatorio.
- `availability_blocks`: exige `created_by`, pero `updated_by` no es obligatorio.

Si la auditoría necesita actor, debes estandarizar:

```javascript
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" }
```

y exigirlos en documentos mutables. Para eventos automatizados utiliza identificadores como:

```text
system:cron-payment-expiry
webhook:wompi
webhook:payu
system:eventbridge
```

Sin esa información, un Change Stream ve qué cambió, pero no puede deducir con certeza qué usuario de Keycloak fue el autor lógico.

## Regla XOR: no hace falta ponerla enteramente en `$jsonSchema`, pero debe existir

Tu criterio es razonable: no es obligatorio imponer la regla XOR en el `$jsonSchema`. La Lambda puede validarla antes de abrir la transacción y la transacción protege la inserción de slots.

Pero el script debe documentar la regla de manera inequívoca:

```text
occupation_type = "appointment":
  appointment_id es obligatorio.
  block_id debe estar ausente.

occupation_type = "block":
  block_id es obligatorio.
  appointment_id debe estar ausente.
```

Además, agrega un índice para liberar slots por origen eficientemente:

```javascript
db.time_slots.createIndex(
  { appointment_id: 1 }
);

db.time_slots.createIndex(
  { block_id: 1 }
);
```

Estos índices no necesitan empezar por `tenant_id` si el identificador `ObjectId` ya es único globalmente y la operación siempre elimina o consulta por el id de origen. El principio “todo índice debe empezar por tenant_id” no puede aplicarse mecánicamente si degrada una consulta crítica por identificador único.

## Conclusión

El script está mucho más cerca de ser una implementación coherente. Cumple las correcciones estructurales principales, pero no está “completo” aún.

Las correcciones que debes aplicar antes de ejecutarlo son:

1. Añadir `provider`, `updated_at` y `operation` como campos obligatorios de `payment_transactions`.
2. Crear índice único parcial para `{ provider, provider_event_id }`.
3. Definir estados completos y consistentes para transacciones de pago y reembolsos.
4. Restringir `ledger.status` y añadir `account` más `direction`.
5. Enlazar `payouts` con `ledger`, mediante `payout_id` o `payout_items`.
6. Agregar archivado explícito antes de TTL en `notifications` y `audit_logs`.
7. Agregar `event_id` único a `audit_logs`.
8. Estandarizar `created_by` y `updated_by` en las entidades mutables.
9. Documentar y aplicar en Lambda la regla XOR de `time_slots`.
10. Crear índices por `appointment_id` y `block_id` en `time_slots`.
11. Cambiar el mensaje final para no afirmar “OCC completa”, porque la OCC depende de las Lambdas y sus filtros condicionales, no del esquema.

Con esas correcciones, el script quedará alineado con la arquitectura propuesta, los requisitos del SRS y el stack de MongoDB Atlas más AWS Lambda, SQS, Keycloak, PayU/Wompi, WhatsApp y Cloudflare R2.

<div align="center">⁂</div>

[^20_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-3.pdf

[^20_2]: https://www.mongodb.com/docs/manual/changeStreams/

[^20_3]: https://www.mongodb.com/docs/manual/reference/cluster-parameters/changeStreamOptions/


---

# Dame las correcciones completas en el script: /\*\*

- ReservaYa — Script de creación de base de datos en MongoDB Atlas
- Ejecutar con mongosh conectado al cluster:

```
- mongosh "mongodb+srv://\<user>:\<pass>@\<cluster>.mongodb.net/reservaya" --file setup-reservaya-atlas.js
```

\*/

use("reservaya");

// ============================================================
// 1. plans
// ============================================================
db.createCollection("plans", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["name", "commission_rate", "active", "version", "created_at", "updated_at"],
properties: {
name: { bsonType: "string" },
commission_rate: { bsonType: "decimal" },
active: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.plans.createIndex({ name: 1 }, { unique: true });

// ============================================================
// 2. tenants
// ============================================================
db.createCollection("tenants", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "plan_id", "timezone", "currency", "settings", "booking_status", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
plan_id: { bsonType: "objectId" },
timezone: { bsonType: "string" },
currency: { bsonType: "string", enum: ["COP", "USD"] },
settings: {
bsonType: "object",
required: ["slot_granularity_minutes", "cancellation_tolerance_hours", "payment_timeout_minutes", "advance_payment_percentage", "preferred_notification_channel"],
properties: {
slot_granularity_minutes: { bsonType: "int", minimum: 5 },
cancellation_tolerance_hours: { bsonType: "int", minimum: 0 },
payment_timeout_minutes: { bsonType: "int", minimum: 1 },
advance_payment_percentage: { bsonType: "int", minimum: 0, maximum: 100 },
preferred_notification_channel: { enum: ["whatsapp", "email", "sms"] }
}
},
booking_status: { enum: ["active", "suspended", "migration"] },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.tenants.createIndex({ tenant_id: 1 }, { unique: true });
db.tenants.createIndex({ deleted_at: 1 });

// ============================================================
// 3. services
// ============================================================
db.createCollection("services", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "price", "duration_minutes", "active", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
description: { bsonType: "string" },
price: { bsonType: "decimal" },
duration_minutes: { bsonType: "int", minimum: 1 },
active: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.services.createIndex({ tenant_id: 1, active: 1, deleted_at: 1 });
db.services.createIndex({ tenant_id: 1, name: 1 });

// ============================================================
// 4. professionals
// ============================================================
db.createCollection("professionals", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "name", "services_ids", "schedule", "active", "keycloak_user_id", "version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
name: { bsonType: "string" },
services_ids: { bsonType: "array", items: { bsonType: "objectId" } },
schedule: { bsonType: "object" },
active: { bsonType: "bool" },
keycloak_user_id: { bsonType: "string" },
version: { bsonType: "int", minimum: 1 },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.professionals.createIndex({ tenant_id: 1, active: 1, deleted_at: 1 });
db.professionals.createIndex({ tenant_id: 1, keycloak_user_id: 1 }, { unique: true });

// ============================================================
// 5. appointments
// ============================================================
db.createCollection("appointments", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "professional_id", "service_id", "service_snapshot", "commission_rate_snapshot",
"plan_id_snapshot", "source", "client_info", "start_time", "end_time", "status", "payment_status",
"version", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
professional_id: { bsonType: "objectId" },
service_id: { bsonType: "objectId" },
service_snapshot: {
bsonType: "object",
required: ["name", "price", "duration_minutes"],
properties: {
name: { bsonType: "string" },
price: { bsonType: "decimal" },
duration_minutes: { bsonType: "int" }
}
},
commission_rate_snapshot: { bsonType: "decimal" },
plan_id_snapshot: { bsonType: "objectId" },
idempotency_key: { bsonType: "string" },
source: { enum: ["web", "whatsapp", "admin"] },
payment_reference: { bsonType: "string" },
client_info: {
bsonType: "object",
required: ["name", "habeas_data_accepted_at"],
properties: {
client_id: { bsonType: "string" },
name: { bsonType: "string" },
phone: { bsonType: "string" },
email: { bsonType: "string" },
habeas_data_accepted_at: { bsonType: "date" },
ip: { bsonType: "string" },
user_agent: { bsonType: "string" }
}
},
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
status: { enum: ["pending_payment", "confirmed", "completed", "no_show", "cancelled", "expired", "needs_reassignment"] },
payment_status: { enum: ["pending", "approved", "rejected", "refunded", "partially_refunded"] },
cancellation: {
bsonType: "object",
required: ["requested_by", "requested_at", "policy_applied", "refund_status"],
properties: {
requested_by: { enum: ["client", "owner", "professional", "system"] },
requested_at: { bsonType: "date" },
reason: { bsonType: "string" },
policy_applied: { enum: ["client_within_window", "client_outside_window", "tenant_cancelled", "no_show", "system_cancelled"] },
processing_fee: { bsonType: "decimal" },
refund_amount: { bsonType: "decimal" },
refund_status: { enum: ["not_applicable", "pending", "approved", "failed"] },
refund_reference: { bsonType: "string" },
resolved_at: { bsonType: "date" }
}
},
needs_reassignment: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.appointments.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{ unique: true, partialFilterExpression: { idempotency_key: { \$exists: true } } }
);
db.appointments.createIndex({ tenant_id: 1, professional_id: 1, start_time: 1 });
db.appointments.createIndex({ tenant_id: 1, payment_reference: 1 }, { unique: true, partialFilterExpression: { payment_reference: { \$exists: true } } });

// ============================================================
// 6. availability_blocks (NUEVA: Identidad de bloqueos)
// ============================================================
db.createCollection("availability_blocks", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "professional_id", "start_time", "end_time", "status", "version", "created_by", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
professional_id: { bsonType: "objectId" },
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
reason: { bsonType: "string" },
status: { enum: ["active", "cancelled"] },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
version: { bsonType: "int", minimum: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.availability_blocks.createIndex({ tenant_id: 1, professional_id: 1, start_time: 1 });

// ============================================================
// 7. time_slots
// ============================================================
db.createCollection("time_slots", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "professional_id", "slot_start", "occupation_type", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
professional_id: { bsonType: "objectId" },
slot_start: { bsonType: "date" },
occupation_type: { enum: ["appointment", "block"] },
appointment_id: { bsonType: "objectId" },
block_id: { bsonType: "objectId" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.time_slots.createIndex({ tenant_id: 1, professional_id: 1, slot_start: 1 }, { unique: true });

// ============================================================
// 8. payment_transactions (NUEVA: Historial crudo de pasarela)
// ============================================================
db.createCollection("payment_transactions", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "provider_transaction_id", "appointment_id", "amount", "currency", "status", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
provider_transaction_id: { bsonType: "string" },
provider_event_id: { bsonType: "string" },
appointment_id: { bsonType: "objectId" },
operation: { enum: ["charge", "refund", "chargeback"] },
amount: { bsonType: "decimal" },
currency: { bsonType: "string" },
status: { enum: ["pending", "approved", "declined", "error"] },
metadata: { bsonType: "object" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.payment_transactions.createIndex({ provider_transaction_id: 1 }, { unique: true });
db.payment_transactions.createIndex({ tenant_id: 1, appointment_id: 1 });

// ============================================================
// 9. ledger (append-only)
// ============================================================
db.createCollection("ledger", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "transaction_id", "type", "amount", "currency", "status", "timestamp"],
properties: {
tenant_id: { bsonType: "string" },
transaction_id: { bsonType: "string" },
appointment_id: { bsonType: "objectId" },
payment_reference: { bsonType: "string" },
type: { enum: ["payment_approved", "payment_rejected", "platform_commission", "refund", "physical_attendance_commission", "payout_weekly", "balance_adjustment"] },
amount: { bsonType: "decimal" },
currency: { bsonType: "string" },
commission_rate_snapshot: { bsonType: "decimal" },
status: { bsonType: "string" },
idempotency_key: { bsonType: "string" },
metadata: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.ledger.createIndex({ transaction_id: 1 }, { unique: true });
db.ledger.createIndex({ tenant_id: 1, timestamp: 1 });

// ============================================================
// 10. whatsapp_conversations
// ============================================================
db.createCollection("whatsapp_conversations", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["conversation_id", "tenant_id", "phone", "whatsapp_message_id", "status", "created_at", "updated_at"],
properties: {
conversation_id: { bsonType: "string" },
tenant_id: { bsonType: "string" },
phone: { bsonType: "string" },
whatsapp_message_id: { bsonType: "string" },
intent: { bsonType: "string" },
payload: { bsonType: "object" },
appointment_id: { bsonType: "objectId" },
status: { bsonType: "string" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.whatsapp_conversations.createIndex({ conversation_id: 1 }, { unique: true });
db.whatsapp_conversations.createIndex({ whatsapp_message_id: 1 }, { unique: true });

// ============================================================
// 11. notifications
// ============================================================
db.createCollection("notifications", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "appointment_id", "channel", "type", "status", "attempts", "created_at"],
properties: {
tenant_id: { bsonType: "string" },
appointment_id: { bsonType: "objectId" },
channel: { enum: ["whatsapp", "email", "sms"] },
type: { enum: ["confirmation", "reminder", "cancellation"] },
status: { enum: ["pending", "sent", "failed", "fallback_sent"] },
provider_message_id: { bsonType: "string" },
attempts: { bsonType: "int", minimum: 0 },
last_error: { bsonType: "string" },
created_at: { bsonType: "date" },
sent_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.notifications.createIndex({ tenant_id: 1, appointment_id: 1, type: 1 });
db.notifications.createIndex({ created_at: 1 }, { expireAfterSeconds: 15552000 });

// ============================================================
// 12. audit_logs
// ============================================================
db.createCollection("audit_logs", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "collection", "document_id", "operation", "actor", "timestamp"],
properties: {
tenant_id: { bsonType: "string" },
collection: { bsonType: "string" },
document_id: { bsonType: "objectId" },
operation: { enum: ["insert", "update", "replace", "delete"] },
actor: { bsonType: "string" },
before: { bsonType: ["object", "null"] },
after: { bsonType: ["object", "null"] },
resume_token: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "moderate",
validationAction: "error"
});
db.audit_logs.createIndex({ tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 });
db.audit_logs.createIndex({ timestamp: 1 }, { expireAfterSeconds: 63072000 });

// ============================================================
// 13. platform_users (NUEVA: Separación de dominio global)
// ============================================================
db.createCollection("platform_users", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["keycloak_user_id", "role", "status", "synced_at"],
properties: {
keycloak_user_id: { bsonType: "string" },
role: { enum: ["admin"] },
status: { enum: ["active", "revoked"] },
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.platform_users.createIndex({ keycloak_user_id: 1 }, { unique: true });

// ============================================================
// 14. tenant_users
// ============================================================
db.createCollection("tenant_users", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "keycloak_user_id", "role", "synced_at"],
properties: {
tenant_id: { bsonType: "string" },
keycloak_user_id: { bsonType: "string" },
role: { enum: ["owner", "professional", "client"] },
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.tenant_users.createIndex({ tenant_id: 1, keycloak_user_id: 1, role: 1 }, { unique: true });

// ============================================================
// 15. payout_accounts
// ============================================================
db.createCollection("payout_accounts", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "provider", "account_type", "account_token", "verification_status", "is_default", "version", "created_by", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
provider: { bsonType: "string" },
account_type: { bsonType: "string" },
account_token: { bsonType: "string" },
account_last4: { bsonType: "string" },
currency: { bsonType: "string" },
verification_status: { enum: ["pending", "verified", "rejected"] },
is_default: { bsonType: "bool" },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
deleted_at: { bsonType: ["date", "null"] },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.payout_accounts.createIndex({ tenant_id: 1, is_default: 1 }, { unique: true, partialFilterExpression: { is_default: true } });
db.payout_accounts.createIndex({ tenant_id: 1, provider: 1, account_token: 1 }, { unique: true });

// ============================================================
// 16. payouts
// ============================================================
db.createCollection("payouts", {
validator: {
\$jsonSchema: {
bsonType: "object",
required: ["tenant_id", "payout_account_id", "period_start", "period_end", "gross_amount", "commission_amount", "net_amount", "currency", "status", "version", "created_by", "created_at", "updated_at"],
properties: {
tenant_id: { bsonType: "string" },
payout_account_id: { bsonType: "objectId" },
period_start: { bsonType: "date" },
period_end: { bsonType: "date" },
gross_amount: { bsonType: "decimal" },
commission_amount: { bsonType: "decimal" },
refund_amount: { bsonType: "decimal" },
debt_amount: { bsonType: "decimal" },
net_amount: { bsonType: "decimal" },
currency: { bsonType: "string" },
status: { enum: ["pending", "processing", "completed", "failed"] },
provider_reference: { bsonType: "string" },
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string" },
updated_by: { bsonType: "string" },
requested_at: { bsonType: "date" },
completed_at: { bsonType: "date" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});
db.payouts.createIndex({ tenant_id: 1, period_start: 1, period_end: 1 }, { unique: true });
db.payouts.createIndex({ provider_reference: 1 }, { unique: true, partialFilterExpression: { provider_reference: { \$exists: true } } });

// ============================================================
// Habilitar pre/post-imagen para auditoría (Change Streams)
// ============================================================
["tenants", "services", "professionals", "appointments", "availability_blocks", "payout_accounts", "payouts"].forEach((coll) => {
db.runCommand({ collMod: coll, changeStreamPreAndPostImages: { enabled: true } });
});

print("✅ Base de datos 'reservaya' creada con 16 colecciones, auditoría OCC completa e índices corregidos.");

Y justifica brevemente en párrafos muy pequeños y detallados el porque de los cambios

A continuación tienes una versión **corregida y endurecida** del script. Mantengo la arquitectura que vienes construyendo, pero aplico los ajustes realmente necesarios: deduplicación de webhooks, estados financieros controlados, trazabilidad de `payouts`, archivado antes de TTL, auditoría con evento único, campos de autoría, índices para liberar slots y validación estructural de horarios.

No añado `additionalProperties: false` globalmente porque los campos `metadata` y `payload` de proveedores externos pueden evolucionar. En lugar de eso, uso validadores estrictos de campos obligatorios y dejo flexibilidad controlada en subdocumentos externos.

```javascript
/**
 * ReservaYa — Script de creación de base de datos en MongoDB Atlas
 *
 * Ejecutar con mongosh:
 * mongosh "mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/reservaya" \
 *   --file setup-reservaya-atlas.js
 *
 * Nota:
 * - Este script crea 16 colecciones.
 * - MongoDB no aplica claves foráneas: las Lambdas deben validar tenant_id
 *   y relaciones entre documentos.
 * - OCC se implementa en la aplicación filtrando por { _id, version } y
 *   usando $inc: { version: 1 }; el esquema solo reserva el campo version.
 * - Los permisos append-only de ledger y audit_logs se configuran en Atlas
 *   Database Access, no mediante este script.
 */

use("reservaya");

// ============================================================
// Helpers de esquema reutilizables
// ============================================================

const auditFields = {
  version: { bsonType: "int", minimum: 1 },
  created_by: { bsonType: "string", minLength: 1 },
  updated_by: { bsonType: "string", minLength: 1 },
  created_at: { bsonType: "date" },
  updated_at: { bsonType: "date" }
};

const softDeleteField = {
  deleted_at: { bsonType: ["date", "null"] }
};

const archiveFields = {
  archived_at: { bsonType: ["date", "null"] },
  archive_object_key: { bsonType: ["string", "null"] }
};

// ============================================================
// 1. plans
// Colección global: no lleva tenant_id.
// ============================================================

db.createCollection("plans", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "name",
        "commission_rate",
        "active",
        "version",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        name: { bsonType: "string", minLength: 1 },
        commission_rate: {
          bsonType: "decimal",
          minimum: Decimal128("0"),
          maximum: Decimal128("1")
        },
        fixed_fee: {
          bsonType: "decimal",
          minimum: Decimal128("0")
        },
        active: { bsonType: "bool" },
        ...auditFields
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.plans.createIndex(
  { name: 1 },
  { unique: true, name: "uq_plans_name" }
);

// ============================================================
// 2. tenants
// ============================================================

db.createCollection("tenants", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "name",
        "plan_id",
        "timezone",
        "currency",
        "settings",
        "booking_status",
        "version",
        "created_by",
        "updated_by",
        "deleted_at",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        name: { bsonType: "string", minLength: 1 },
        plan_id: { bsonType: "objectId" },
        timezone: { bsonType: "string", minLength: 1 },
        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },
        settings: {
          bsonType: "object",
          required: [
            "slot_granularity_minutes",
            "cancellation_tolerance_hours",
            "payment_timeout_minutes",
            "advance_payment_percentage",
            "preferred_notification_channel"
          ],
          properties: {
            slot_granularity_minutes: {
              bsonType: "int",
              minimum: 5
            },
            cancellation_tolerance_hours: {
              bsonType: "int",
              minimum: 0
            },
            payment_timeout_minutes: {
              bsonType: "int",
              minimum: 1
            },
            advance_payment_percentage: {
              bsonType: "int",
              minimum: 0,
              maximum: 100
            },
            preferred_notification_channel: {
              bsonType: "string",
              enum: ["whatsapp", "email", "sms"]
            }
          }
        },
        booking_status: {
          bsonType: "string",
          enum: ["active", "suspended", "migration"]
        },
        ...auditFields,
        ...softDeleteField
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.tenants.createIndex(
  { tenant_id: 1 },
  { unique: true, name: "uq_tenants_tenant_id" }
);

db.tenants.createIndex(
  { deleted_at: 1 },
  { name: "idx_tenants_deleted_at" }
);

// ============================================================
// 3. services
// ============================================================

db.createCollection("services", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "name",
        "price",
        "duration_minutes",
        "active",
        "version",
        "created_by",
        "updated_by",
        "deleted_at",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        name: { bsonType: "string", minLength: 1 },
        description: { bsonType: "string" },
        price: {
          bsonType: "decimal",
          minimum: Decimal128("0")
        },
        duration_minutes: {
          bsonType: "int",
          minimum: 1
        },
        active: { bsonType: "bool" },
        ...auditFields,
        ...softDeleteField
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.services.createIndex(
  { tenant_id: 1, active: 1, deleted_at: 1 },
  { name: "idx_services_active_catalog" }
);

db.services.createIndex(
  { tenant_id: 1, name: 1 },
  { name: "idx_services_name" }
);

// ============================================================
// 4. professionals
// ============================================================

const workIntervalSchema = {
  bsonType: "object",
  required: ["start", "end"],
  properties: {
    start: {
      bsonType: "string",
      pattern: "^([^21_01][0-9]|2[0-3]):[0-5][0-9]$"
    },
    end: {
      bsonType: "string",
      pattern: "^([^21_01][0-9]|2[0-3]):[0-5][0-9]$"
    }
  }
};

db.createCollection("professionals", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "name",
        "services_ids",
        "schedule",
        "active",
        "keycloak_user_id",
        "version",
        "created_by",
        "updated_by",
        "deleted_at",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        name: { bsonType: "string", minLength: 1 },
        services_ids: {
          bsonType: "array",
          minItems: 1,
          items: { bsonType: "objectId" }
        },
        schedule: {
          bsonType: "object",
          properties: {
            monday: { bsonType: "array", items: workIntervalSchema },
            tuesday: { bsonType: "array", items: workIntervalSchema },
            wednesday: { bsonType: "array", items: workIntervalSchema },
            thursday: { bsonType: "array", items: workIntervalSchema },
            friday: { bsonType: "array", items: workIntervalSchema },
            saturday: { bsonType: "array", items: workIntervalSchema },
            sunday: { bsonType: "array", items: workIntervalSchema }
          }
        },
        active: { bsonType: "bool" },
        keycloak_user_id: { bsonType: "string", minLength: 1 },
        ...auditFields,
        ...softDeleteField
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.professionals.createIndex(
  { tenant_id: 1, active: 1, deleted_at: 1 },
  { name: "idx_professionals_active" }
);

db.professionals.createIndex(
  { tenant_id: 1, keycloak_user_id: 1 },
  {
    unique: true,
    partialFilterExpression: { deleted_at: null },
    name: "uq_professionals_keycloak_active"
  }
);

// ============================================================
// 5. appointments
// ============================================================

db.createCollection("appointments", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "professional_id",
        "service_id",
        "service_snapshot",
        "commission_rate_snapshot",
        "plan_id_snapshot",
        "source",
        "client_info",
        "start_time",
        "end_time",
        "status",
        "payment_status",
        "needs_reassignment",
        "version",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        professional_id: { bsonType: "objectId" },
        service_id: { bsonType: "objectId" },
        service_snapshot: {
          bsonType: "object",
          required: ["name", "price", "duration_minutes"],
          properties: {
            name: { bsonType: "string", minLength: 1 },
            price: { bsonType: "decimal", minimum: Decimal128("0") },
            duration_minutes: { bsonType: "int", minimum: 1 }
          }
        },
        commission_rate_snapshot: {
          bsonType: "decimal",
          minimum: Decimal128("0"),
          maximum: Decimal128("1")
        },
        plan_id_snapshot: { bsonType: "objectId" },
        idempotency_key: { bsonType: "string", minLength: 1 },
        source: {
          bsonType: "string",
          enum: ["web", "whatsapp", "admin"]
        },
        payment_reference: { bsonType: "string", minLength: 1 },
        client_info: {
          bsonType: "object",
          required: ["name", "habeas_data_accepted_at"],
          properties: {
            client_id: { bsonType: "string" },
            name: { bsonType: "string", minLength: 1 },
            phone: { bsonType: "string" },
            email: { bsonType: "string" },
            habeas_data_accepted_at: { bsonType: "date" },
            ip: { bsonType: "string" },
            user_agent: { bsonType: "string" }
          }
        },
        start_time: { bsonType: "date" },
        end_time: { bsonType: "date" },
        status: {
          bsonType: "string",
          enum: [
            "pending_payment",
            "confirmed",
            "completed",
            "no_show",
            "cancelled",
            "expired",
            "needs_reassignment"
          ]
        },
        payment_status: {
          bsonType: "string",
          enum: [
            "pending",
            "approved",
            "rejected",
            "refunded",
            "partially_refunded"
          ]
        },
        cancellation: {
          bsonType: "object",
          required: [
            "requested_by",
            "requested_at",
            "policy_applied",
            "processing_fee",
            "refund_amount",
            "refund_status"
          ],
          properties: {
            requested_by: {
              bsonType: "string",
              enum: ["client", "owner", "professional", "system"]
            },
            requested_at: { bsonType: "date" },
            reason: { bsonType: "string" },
            policy_applied: {
              bsonType: "string",
              enum: [
                "client_within_window",
                "client_outside_window",
                "tenant_cancelled",
                "no_show",
                "system_cancelled"
              ]
            },
            processing_fee: {
              bsonType: "decimal",
              minimum: Decimal128("0")
            },
            refund_amount: {
              bsonType: "decimal",
              minimum: Decimal128("0")
            },
            refund_status: {
              bsonType: "string",
              enum: [
                "not_applicable",
                "pending",
                "approved",
                "failed"
              ]
            },
            refund_reference: { bsonType: "string" },
            resolved_at: { bsonType: "date" }
          }
        },
        needs_reassignment: { bsonType: "bool" },
        ...auditFields
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.appointments.createIndex(
  { tenant_id: 1, idempotency_key: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotency_key: { $exists: true }
    },
    name: "uq_appointments_idempotency"
  }
);

db.appointments.createIndex(
  { tenant_id: 1, professional_id: 1, start_time: 1 },
  { name: "idx_appointments_professional_agenda" }
);

db.appointments.createIndex(
  { tenant_id: 1, payment_reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      payment_reference: { $exists: true }
    },
    name: "uq_appointments_payment_reference"
  }
);

db.appointments.createIndex(
  { tenant_id: 1, status: 1, payment_status: 1, created_at: 1 },
  { name: "idx_appointments_payment_expiry" }
);

// ============================================================
// 6. availability_blocks
// ============================================================

db.createCollection("availability_blocks", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "professional_id",
        "start_time",
        "end_time",
        "status",
        "version",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        professional_id: { bsonType: "objectId" },
        start_time: { bsonType: "date" },
        end_time: { bsonType: "date" },
        reason: { bsonType: "string" },
        status: {
          bsonType: "string",
          enum: ["active", "cancelled"]
        },
        ...auditFields
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.availability_blocks.createIndex(
  { tenant_id: 1, professional_id: 1, start_time: 1 },
  { name: "idx_availability_blocks_professional" }
);

// ============================================================
// 7. time_slots
// ============================================================

db.createCollection("time_slots", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "professional_id",
        "slot_start",
        "occupation_type",
        "created_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        professional_id: { bsonType: "objectId" },
        slot_start: { bsonType: "date" },
        occupation_type: {
          bsonType: "string",
          enum: ["appointment", "block"]
        },
        appointment_id: { bsonType: "objectId" },
        block_id: { bsonType: "objectId" },
        created_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.time_slots.createIndex(
  { tenant_id: 1, professional_id: 1, slot_start: 1 },
  {
    unique: true,
    name: "uq_time_slots_professional_start"
  }
);

db.time_slots.createIndex(
  { appointment_id: 1 },
  {
    sparse: true,
    name: "idx_time_slots_appointment"
  }
);

db.time_slots.createIndex(
  { block_id: 1 },
  {
    sparse: true,
    name: "idx_time_slots_block"
  }
);

/*
Regla que debe imponer la Lambda antes de abrir la transacción:

occupation_type === "appointment":
  - appointment_id obligatorio.
  - block_id ausente.

occupation_type === "block":
  - block_id obligatorio.
  - appointment_id ausente.

La creación de una cita o un bloqueo debe crear su documento principal y
todos sus time_slots dentro de la misma transacción.
*/

// ============================================================
// 8. payment_transactions
// ============================================================

db.createCollection("payment_transactions", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "appointment_id",
        "provider",
        "operation",
        "internal_reference",
        "amount",
        "currency",
        "status",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        appointment_id: { bsonType: "objectId" },
        provider: {
          bsonType: "string",
          enum: ["wompi", "payu"]
        },
        provider_transaction_id: { bsonType: "string" },
        provider_event_id: { bsonType: "string" },
        internal_reference: { bsonType: "string", minLength: 1 },
        operation: {
          bsonType: "string",
          enum: ["charge", "refund", "chargeback", "payout"]
        },
        amount: {
          bsonType: "decimal",
          minimum: Decimal128("0")
        },
        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },
        status: {
          bsonType: "string",
          enum: [
            "pending",
            "approved",
            "declined",
            "failed",
            "refunded",
            "partially_refunded"
          ]
        },
        metadata: { bsonType: "object" },
        created_at: { bsonType: "date" },
        updated_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.payment_transactions.createIndex(
  { tenant_id: 1, internal_reference: 1 },
  {
    unique: true,
    name: "uq_payment_transactions_internal_reference"
  }
);

db.payment_transactions.createIndex(
  { provider: 1, provider_transaction_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provider_transaction_id: { $exists: true }
    },
    name: "uq_payment_transactions_provider_transaction"
  }
);

db.payment_transactions.createIndex(
  { provider: 1, provider_event_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provider_event_id: { $exists: true }
    },
    name: "uq_payment_transactions_provider_event"
  }
);

db.payment_transactions.createIndex(
  { tenant_id: 1, appointment_id: 1, created_at: -1 },
  { name: "idx_payment_transactions_appointment" }
);

// ============================================================
// 9. ledger
// Append-only: permisos insert/find configurados en Atlas.
// ============================================================

db.createCollection("ledger", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "transaction_id",
        "type",
        "account",
        "direction",
        "amount",
        "currency",
        "status",
        "timestamp"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        transaction_id: { bsonType: "string", minLength: 1 },
        appointment_id: { bsonType: "objectId" },
        payout_id: { bsonType: "objectId" },
        payment_transaction_id: { bsonType: "objectId" },
        payment_reference: { bsonType: "string" },
        type: {
          bsonType: "string",
          enum: [
            "payment_approved",
            "payment_rejected",
            "platform_commission",
            "tenant_credit",
            "refund",
            "processing_fee",
            "physical_attendance_commission",
            "payout_weekly",
            "balance_adjustment"
          ]
        },
        account: {
          bsonType: "string",
          enum: [
            "tenant_balance",
            "platform_revenue",
            "customer_refund_liability",
            "payout_liability",
            "payment_event"
          ]
        },
        direction: {
          bsonType: "string",
          enum: ["credit", "debit", "neutral"]
        },
        amount: {
          bsonType: "decimal",
          minimum: Decimal128("0")
        },
        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },
        commission_rate_snapshot: {
          bsonType: "decimal",
          minimum: Decimal128("0"),
          maximum: Decimal128("1")
        },
        status: {
          bsonType: "string",
          enum: ["pending", "posted", "reversed", "failed"]
        },
        idempotency_key: { bsonType: "string" },
        source: { bsonType: "string" },
        source_event_id: { bsonType: "string" },
        metadata: { bsonType: "object" },
        timestamp: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.ledger.createIndex(
  { transaction_id: 1 },
  {
    unique: true,
    name: "uq_ledger_transaction_id"
  }
);

db.ledger.createIndex(
  { tenant_id: 1, timestamp: 1 },
  { name: "idx_ledger_tenant_timestamp" }
);

db.ledger.createIndex(
  { tenant_id: 1, appointment_id: 1, timestamp: 1 },
  { name: "idx_ledger_appointment" }
);

db.ledger.createIndex(
  { tenant_id: 1, payout_id: 1, timestamp: 1 },
  {
    sparse: true,
    name: "idx_ledger_payout"
  }
);

db.ledger.createIndex(
  { tenant_id: 1, idempotency_key: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotency_key: { $exists: true }
    },
    name: "uq_ledger_idempotency"
  }
);

/*
Convención:

payment_rejected:
  account: "payment_event"
  direction: "neutral"
  amount: Decimal128("0")
  status: "posted"

Las correcciones financieras se registran con nuevos asientos
compensatorios; nunca con update/delete de un asiento existente.
*/

// ============================================================
// 10. whatsapp_conversations
// ============================================================

db.createCollection("whatsapp_conversations", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "conversation_id",
        "tenant_id",
        "phone",
        "whatsapp_message_id",
        "status",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        conversation_id: { bsonType: "string", minLength: 1 },
        tenant_id: { bsonType: "string", minLength: 1 },
        phone: { bsonType: "string", minLength: 1 },
        whatsapp_message_id: { bsonType: "string", minLength: 1 },
        intent: { bsonType: "string" },
        payload: { bsonType: "object" },
        appointment_id: { bsonType: "objectId" },
        status: {
          bsonType: "string",
          enum: [
            "received",
            "processing",
            "waiting_customer",
            "payment_pending",
            "completed",
            "failed",
            "redirected_to_web"
          ]
        },
        created_at: { bsonType: "date" },
        updated_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.whatsapp_conversations.createIndex(
  { conversation_id: 1 },
  {
    unique: true,
    name: "uq_whatsapp_conversations_conversation"
  }
);

db.whatsapp_conversations.createIndex(
  { whatsapp_message_id: 1 },
  {
    unique: true,
    name: "uq_whatsapp_conversations_message"
  }
);

db.whatsapp_conversations.createIndex(
  { tenant_id: 1, phone: 1, created_at: -1 },
  { name: "idx_whatsapp_conversations_client" }
);

// ============================================================
// 11. notifications
// ============================================================

db.createCollection("notifications", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "appointment_id",
        "channel",
        "type",
        "status",
        "attempts",
        "archived",
        "created_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        appointment_id: { bsonType: "objectId" },
        channel: {
          bsonType: "string",
          enum: ["whatsapp", "email", "sms"]
        },
        type: {
          bsonType: "string",
          enum: ["confirmation", "reminder", "cancellation"]
        },
        status: {
          bsonType: "string",
          enum: ["pending", "sent", "failed", "fallback_sent"]
        },
        provider_message_id: { bsonType: "string" },
        attempts: { bsonType: "int", minimum: 0 },
        last_error: { bsonType: "string" },
        archived: { bsonType: "bool" },
        ...archiveFields,
        created_at: { bsonType: "date" },
        sent_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.notifications.createIndex(
  { tenant_id: 1, appointment_id: 1, type: 1 },
  { name: "idx_notifications_appointment_type" }
);

db.notifications.createIndex(
  { status: 1, created_at: 1 },
  { name: "idx_notifications_delivery_queue" }
);

/*
TTL solo purga notificaciones ya archivadas y cerradas.
Antes, una Lambda programada debe exportarlas a Cloudflare R2,
verificar el objeto y marcar archived: true.
*/
db.notifications.createIndex(
  { created_at: 1 },
  {
    expireAfterSeconds: 15552000,
    partialFilterExpression: {
      archived: true,
      status: { $in: ["sent", "failed", "fallback_sent"] }
    },
    name: "ttl_notifications_archived"
  }
);

// ============================================================
// 12. audit_logs
// ============================================================

db.createCollection("audit_logs", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "event_id",
        "tenant_id",
        "collection",
        "document_id",
        "operation",
        "actor",
        "archived",
        "timestamp"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        event_id: { bsonType: "string", minLength: 1 },
        tenant_id: { bsonType: "string", minLength: 1 },
        collection: { bsonType: "string", minLength: 1 },
        document_id: { bsonType: "objectId" },
        operation: {
          bsonType: "string",
          enum: ["insert", "update", "replace", "delete"]
        },
        actor: { bsonType: "string", minLength: 1 },
        before: { bsonType: ["object", "null"] },
        after: { bsonType: ["object", "null"] },
        resume_token: { bsonType: "object" },
        archived: { bsonType: "bool" },
        ...archiveFields,
        timestamp: { bsonType: "date" }
      }
    }
  },
  validationLevel: "moderate",
  validationAction: "error"
});

db.audit_logs.createIndex(
  { event_id: 1 },
  {
    unique: true,
    name: "uq_audit_logs_event"
  }
);

db.audit_logs.createIndex(
  { tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 },
  { name: "idx_audit_logs_document_history" }
);

db.audit_logs.createIndex(
  { actor: 1, timestamp: -1 },
  { name: "idx_audit_logs_actor_history" }
);

/*
La exportación a R2 debe marcar archived: true antes de que el TTL
elimine el documento.
*/
db.audit_logs.createIndex(
  { timestamp: 1 },
  {
    expireAfterSeconds: 63072000,
    partialFilterExpression: {
      archived: true
    },
    name: "ttl_audit_logs_archived"
  }
);

// ============================================================
// 13. platform_users
// Administradores globales: no pertenecen a tenant.
// ============================================================

db.createCollection("platform_users", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "keycloak_user_id",
        "role",
        "status",
        "synced_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        keycloak_user_id: { bsonType: "string", minLength: 1 },
        role: {
          bsonType: "string",
          enum: ["admin"]
        },
        status: {
          bsonType: "string",
          enum: ["active", "revoked"]
        },
        synced_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.platform_users.createIndex(
  { keycloak_user_id: 1 },
  {
    unique: true,
    name: "uq_platform_users_keycloak"
  }
);

// ============================================================
// 14. tenant_users
// Roles por negocio. Un usuario puede tener varios roles.
// ============================================================

db.createCollection("tenant_users", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "keycloak_user_id",
        "role",
        "status",
        "synced_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        keycloak_user_id: { bsonType: "string", minLength: 1 },
        role: {
          bsonType: "string",
          enum: ["owner", "professional", "client"]
        },
        status: {
          bsonType: "string",
          enum: ["active", "revoked"]
        },
        synced_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.tenant_users.createIndex(
  { tenant_id: 1, keycloak_user_id: 1, role: 1 },
  {
    unique: true,
    name: "uq_tenant_users_membership_role"
  }
);

// ============================================================
// 15. payout_accounts
// ============================================================

db.createCollection("payout_accounts", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "provider",
        "account_type",
        "account_token",
        "currency",
        "verification_status",
        "is_default",
        "version",
        "created_by",
        "updated_by",
        "deleted_at",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        provider: {
          bsonType: "string",
          enum: ["wompi", "payu", "bank_transfer"]
        },
        account_type: {
          bsonType: "string",
          enum: ["bank_account", "digital_wallet"]
        },
        account_token: { bsonType: "string", minLength: 1 },
        account_last4: {
          bsonType: "string",
          pattern: "^[0-9]{4}$"
        },
        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },
        verification_status: {
          bsonType: "string",
          enum: ["pending", "verified", "rejected"]
        },
        is_default: { bsonType: "bool" },
        ...auditFields,
        ...softDeleteField
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.payout_accounts.createIndex(
  { tenant_id: 1, is_default: 1 },
  {
    unique: true,
    partialFilterExpression: {
      is_default: true,
      deleted_at: null
    },
    name: "uq_payout_accounts_default"
  }
);

db.payout_accounts.createIndex(
  { tenant_id: 1, provider: 1, account_token: 1 },
  {
    unique: true,
    name: "uq_payout_accounts_token"
  }
);

// ============================================================
// 16. payouts
// ============================================================

db.createCollection("payouts", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "payout_account_id",
        "period_start",
        "period_end",
        "gross_amount",
        "commission_amount",
        "refund_amount",
        "debt_amount",
        "net_amount",
        "currency",
        "status",
        "version",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        payout_account_id: { bsonType: "objectId" },
        period_start: { bsonType: "date" },
        period_end: { bsonType: "date" },
        gross_amount: {
          bsonType: "decimal",
          minimum: Decimal128("0")
        },
        commission_amount: {
          bsonType: "decimal",
          minimum: Decimal128("0")
        },
        refund_amount: {
          bsonType: "decimal",
          minimum: Decimal128("0")
        },
        debt_amount: {
          bsonType: "decimal",
          minimum: Decimal128("0")
        },
        net_amount: {
          bsonType: "decimal",
          minimum: Decimal128("0")
        },
        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },
        status: {
          bsonType: "string",
          enum: [
            "pending",
            "processing",
            "completed",
            "failed",
            "cancelled"
          ]
        },
        provider_reference: { bsonType: "string" },
        requested_at: { bsonType: "date" },
        completed_at: { bsonType: "date" },
        ...auditFields
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.payouts.createIndex(
  { tenant_id: 1, period_start: 1, period_end: 1 },
  {
    unique: true,
    name: "uq_payouts_tenant_period"
  }
);

db.payouts.createIndex(
  { tenant_id: 1, status: 1, created_at: -1 },
  { name: "idx_payouts_status" }
);

db.payouts.createIndex(
  { provider_reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provider_reference: { $exists: true }
    },
    name: "uq_payouts_provider_reference"
  }
);

// ============================================================
// Pre/post-imágenes para auditoría de operaciones mutables.
// El listener debe generar event_id estable y deduplicar en audit_logs.
// ============================================================

[
  "plans",
  "tenants",
  "services",
  "professionals",
  "appointments",
  "availability_blocks",
  "payment_transactions",
  "payout_accounts",
  "payouts"
].forEach((collectionName) => {
  db.runCommand({
    collMod: collectionName,
    changeStreamPreAndPostImages: {
      enabled: true
    }
  });
});

print("✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.");
```


## Cambios aplicados

### Webhooks de pago

`payment_transactions` ahora exige `provider`, `operation`, `internal_reference`, `amount`, moneda, estado y fechas. Antes podía almacenarse una transacción sin saber a qué proveedor pertenecía o si era un cobro, una devolución o un contracargo.

Se creó un índice único parcial para:

```javascript
{ provider: 1, provider_event_id: 1 }
```

Con ello, si Wompi o PayU reenvían el mismo webhook, la segunda inserción falla por unicidad y el backend lo trata como evento ya procesado. Esto evita confirmar una cita o insertar movimientos financieros dos veces.

### Ledger financiero

El Ledger conserva `payment_rejected`, como indicaste, pero ahora no queda ambiguo: se representa como un evento neutro con monto cero y sin efecto sobre el saldo del negocio.

Se agregaron `account` y `direction`. Un número por sí solo no explica quién recibe o pierde dinero; estos campos permiten diferenciar saldo del tenant, ingresos de la plataforma, obligación de reembolso, obligación de pago o evento informativo.

`ledger.status` pasó de ser un string abierto a una enumeración controlada: `pending`, `posted`, `reversed` o `failed`. Esto evita estados arbitrarios y mejora la trazabilidad.

También se agregaron `payout_id` y `payment_transaction_id`, que conectan cada asiento con la transferencia o interacción técnica de pago que lo originó.

### Bloqueos y slots

Se mantiene `availability_blocks` como entidad principal de ausencias o cierres, y `time_slots` materializa cada bloque ocupado. Esto permite consultar y cancelar un bloqueo completo sin buscar manualmente cientos de slots.

Los índices por `appointment_id` y `block_id` permiten liberar rápidamente todos los slots de una cita vencida o de un bloqueo cancelado.

La regla XOR entre `appointment_id` y `block_id` se mantiene como validación de Lambda. Es apropiado: el backend puede verificar la intención antes de abrir la transacción y el índice único sigue protegiendo la concurrencia real.

### Cancelaciones y reembolsos

El subdocumento `cancellation` ahora incluye solicitante, fecha, regla aplicada, tarifa de procesamiento, valor devuelto, estado de devolución y referencia del proveedor.

Esto permite aplicar las reglas del SRS: devolución descontando tarifa si cancela el cliente dentro del plazo; devolución completa si cancela el negocio; y sin devolución fuera de plazo o por inasistencia. La cita conserva la explicación operativa y el Ledger registra el movimiento monetario.

### Auditoría y archivado

`audit_logs` ahora tiene `event_id` único. Esto protege contra eventos duplicados si el consumidor del Change Stream se reinicia o reanuda desde un token anterior.

Los TTL ya no deberían borrar indiscriminadamente datos de auditoría o notificaciones. Se agregaron `archived`, `archived_at` y `archive_object_key`; la Lambda de EventBridge debe exportar primero los registros a Cloudflare R2, verificar la carga y solo después marcar `archived: true`.

El TTL queda como mecanismo de purga posterior a una exportación comprobada, no como sustituto de respaldo.

### Cuentas y liquidaciones

`payout_accounts` ahora exige cuenta tokenizada, estado de verificación, moneda, auditoría y soft delete. El índice parcial garantiza que solo haya una cuenta predeterminada activa por tenant.

`payouts` ahora exige el período de liquidación y el desglose de montos: bruto, comisiones, reembolsos, deuda y neto. El índice único por tenant y período evita pagar dos veces la misma semana.

### Usuarios globales y de tenant

`platform_users` almacena únicamente administradores globales. `tenant_users` almacena propietarios, profesionales y clientes asociados a un negocio específico.

El índice de `tenant_users` incluye el rol, permitiendo que una persona sea, por ejemplo, propietaria y profesional del mismo tenant sin duplicar erróneamente el registro.

<span style="display:none">[^21_1]</span>

<div align="center">⁂</div>

[^21_1]: https://docs.aws.amazon.com/en_us/eventbridge/latest/userguide/eb-scheduled-rule-pattern.html


---

# ¿Que opinas de estos dos ajustes?

Restricción del proveedor de pagos: En la colección payment_transactions, limitaste el campo provider estrictamente a ["wompi", "payu"]. El alcance del proyecto menciona explícitamente a Mercado Pago como alternativa para la Fase 1, y el requisito RF-4.3 exige una interfaz abstracta (plug-and-play) preparada para conectar nuevas pasarelas sin modificar el núcleo. Limitar esto en el esquema de base de datos obligaría a ejecutar un comando collMod (modificación estructural) cada vez que el negocio conecte un nuevo proveedor, rompiendo la arquitectura plug-and-play.
PDF+ 1

Vestigios de pagos físicos: En la colección ledger, el enumerador type aún conserva el valor "physical_attendance_commission". Como establecen los requisitos RF-4.3 y RF-4.4, el cobro del anticipo vía pasarela web integrada es una condición obligatoria para confirmar cualquier reserva. Mantener valores asociados a comisiones por pagos físicos en el esquema contable genera deuda técnica y confusión semántica sobre el modelo de monetización.
PDF

Refuta, y si es necesario, corrige el script:
/\*\*

- ReservaYa — Script de creación de base de datos en MongoDB Atlas
- 
- Ejecutar con mongosh:

```
- mongosh "mongodb+srv://\<user>:\<pass>@\<cluster>.mongodb.net/reservaya" \\
```

- --file setup-reservaya-atlas.js
- 
- Nota:
-     - Este script crea 16 colecciones.
-     - MongoDB no aplica claves foráneas: las Lambdas deben validar tenant_id
- y relaciones entre documentos.
-     - OCC se implementa en la aplicación filtrando por { \_id, version } y
- usando \$inc: { version: 1 }; el esquema solo reserva el campo version.
-     - Los permisos append-only de ledger y audit_logs se configuran en Atlas
- Database Access, no mediante este script.
\*/

use("reservaya");

// ============================================================
// Helpers de esquema reutilizables
// ============================================================

const auditFields = {
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string", minLength: 1 },
updated_by: { bsonType: "string", minLength: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
};

const softDeleteField = {
deleted_at: { bsonType: ["date", "null"] }
};

const archiveFields = {
archived_at: { bsonType: ["date", "null"] },
archive_object_key: { bsonType: ["string", "null"] }
};

// ============================================================
// 1. plans
// Colección global: no lleva tenant_id.
// ============================================================

db.createCollection("plans", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"name",
"commission_rate",
"active",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
name: { bsonType: "string", minLength: 1 },
commission_rate: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
fixed_fee: {
bsonType: "decimal",
minimum: Decimal128("0")
},
active: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.plans.createIndex(
{ name: 1 },
{ unique: true, name: "uq_plans_name" }
);

// ============================================================
// 2. tenants
// ============================================================

db.createCollection("tenants", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"plan_id",
"timezone",
"currency",
"settings",
"booking_status",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
plan_id: { bsonType: "objectId" },
timezone: { bsonType: "string", minLength: 1 },
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
settings: {
bsonType: "object",

required: $$
"slot_granularity_minutes",
"cancellation_tolerance_hours",
"payment_timeout_minutes",
"advance_payment_percentage",
"preferred_notification_channel"
$$,

properties: {
slot_granularity_minutes: {
bsonType: "int",
minimum: 5
},
cancellation_tolerance_hours: {
bsonType: "int",
minimum: 0
},
payment_timeout_minutes: {
bsonType: "int",
minimum: 1
},
advance_payment_percentage: {
bsonType: "int",
minimum: 0,
maximum: 100
},
preferred_notification_channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
}
}
},
booking_status: {
bsonType: "string",
enum: ["active", "suspended", "migration"]
},
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenants.createIndex(
{ tenant_id: 1 },
{ unique: true, name: "uq_tenants_tenant_id" }
);

db.tenants.createIndex(
{ deleted_at: 1 },
{ name: "idx_tenants_deleted_at" }
);

// ============================================================
// 3. services
// ============================================================

db.createCollection("services", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"price",
"duration_minutes",
"active",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
description: { bsonType: "string" },
price: {
bsonType: "decimal",
minimum: Decimal128("0")
},
duration_minutes: {
bsonType: "int",
minimum: 1
},
active: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.services.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{ name: "idx_services_active_catalog" }
);

db.services.createIndex(
{ tenant_id: 1, name: 1 },
{ name: "idx_services_name" }
);

// ============================================================
// 4. professionals
// ============================================================

const workIntervalSchema = {
bsonType: "object",
required: ["start", "end"],
properties: {
start: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
},
end: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
}
}
};

db.createCollection("professionals", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"services_ids",
"schedule",
"active",
"keycloak_user_id",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
services_ids: {
bsonType: "array",
minItems: 1,
items: { bsonType: "objectId" }
},
schedule: {
bsonType: "object",
properties: {
monday: { bsonType: "array", items: workIntervalSchema },
tuesday: { bsonType: "array", items: workIntervalSchema },
wednesday: { bsonType: "array", items: workIntervalSchema },
thursday: { bsonType: "array", items: workIntervalSchema },
friday: { bsonType: "array", items: workIntervalSchema },
saturday: { bsonType: "array", items: workIntervalSchema },
sunday: { bsonType: "array", items: workIntervalSchema }
}
},
active: { bsonType: "bool" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.professionals.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{ name: "idx_professionals_active" }
);

db.professionals.createIndex(
{ tenant_id: 1, keycloak_user_id: 1 },
{
unique: true,
partialFilterExpression: { deleted_at: null },
name: "uq_professionals_keycloak_active"
}
);

// ============================================================
// 5. appointments
// ============================================================

db.createCollection("appointments", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"service_id",
"service_snapshot",
"commission_rate_snapshot",
"plan_id_snapshot",
"source",
"client_info",
"start_time",
"end_time",
"status",
"payment_status",
"needs_reassignment",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
service_id: { bsonType: "objectId" },
service_snapshot: {
bsonType: "object",
required: ["name", "price", "duration_minutes"],
properties: {
name: { bsonType: "string", minLength: 1 },
price: { bsonType: "decimal", minimum: Decimal128("0") },
duration_minutes: { bsonType: "int", minimum: 1 }
}
},
commission_rate_snapshot: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
plan_id_snapshot: { bsonType: "objectId" },
idempotency_key: { bsonType: "string", minLength: 1 },
source: {
bsonType: "string",
enum: ["web", "whatsapp", "admin"]
},
payment_reference: { bsonType: "string", minLength: 1 },
client_info: {
bsonType: "object",
required: ["name", "habeas_data_accepted_at"],
properties: {
client_id: { bsonType: "string" },
name: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string" },
email: { bsonType: "string" },
habeas_data_accepted_at: { bsonType: "date" },
ip: { bsonType: "string" },
user_agent: { bsonType: "string" }
}
},
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
status: {
bsonType: "string",

enum: $$
"pending_payment",
"confirmed",
"completed",
"no_show",
"cancelled",
"expired",
"needs_reassignment"
$$

},
payment_status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"rejected",
"refunded",
"partially_refunded"
$$

},
cancellation: {
bsonType: "object",

required: $$
"requested_by",
"requested_at",
"policy_applied",
"processing_fee",
"refund_amount",
"refund_status"
$$,

properties: {
requested_by: {
bsonType: "string",
enum: ["client", "owner", "professional", "system"]
},
requested_at: { bsonType: "date" },
reason: { bsonType: "string" },
policy_applied: {
bsonType: "string",

enum: $$
"client_within_window",
"client_outside_window",
"tenant_cancelled",
"no_show",
"system_cancelled"
$$

},
processing_fee: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_status: {
bsonType: "string",

enum: $$
"not_applicable",
"pending",
"approved",
"failed"
$$

},
refund_reference: { bsonType: "string" },
resolved_at: { bsonType: "date" }
}
},
needs_reassignment: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.appointments.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_appointments_idempotency"
}
);

db.appointments.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{ name: "idx_appointments_professional_agenda" }
);

db.appointments.createIndex(
{ tenant_id: 1, payment_reference: 1 },
{
unique: true,
partialFilterExpression: {
payment_reference: { \$exists: true }
},
name: "uq_appointments_payment_reference"
}
);

db.appointments.createIndex(
{ tenant_id: 1, status: 1, payment_status: 1, created_at: 1 },
{ name: "idx_appointments_payment_expiry" }
);

// ============================================================
// 6. availability_blocks
// ============================================================

db.createCollection("availability_blocks", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"start_time",
"end_time",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
reason: { bsonType: "string" },
status: {
bsonType: "string",
enum: ["active", "cancelled"]
},
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.availability_blocks.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{ name: "idx_availability_blocks_professional" }
);

// ============================================================
// 7. time_slots
// ============================================================

db.createCollection("time_slots", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"slot_start",
"occupation_type",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
slot_start: { bsonType: "date" },
occupation_type: {
bsonType: "string",
enum: ["appointment", "block"]
},
appointment_id: { bsonType: "objectId" },
block_id: { bsonType: "objectId" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.time_slots.createIndex(
{ tenant_id: 1, professional_id: 1, slot_start: 1 },
{
unique: true,
name: "uq_time_slots_professional_start"
}
);

db.time_slots.createIndex(
{ appointment_id: 1 },
{
sparse: true,
name: "idx_time_slots_appointment"
}
);

db.time_slots.createIndex(
{ block_id: 1 },
{
sparse: true,
name: "idx_time_slots_block"
}
);

/\*
Regla que debe imponer la Lambda antes de abrir la transacción:

occupation_type === "appointment":

- appointment_id obligatorio.
- block_id ausente.

occupation_type === "block":

- block_id obligatorio.
- appointment_id ausente.

La creación de una cita o un bloqueo debe crear su documento principal y
todos sus time_slots dentro de la misma transacción.
\*/

// ============================================================
// 8. payment_transactions
// ============================================================

db.createCollection("payment_transactions", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"appointment_id",
"provider",
"operation",
"internal_reference",
"amount",
"currency",
"status",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
provider: {
bsonType: "string",
enum: ["wompi", "payu"]
},
provider_transaction_id: { bsonType: "string" },
provider_event_id: { bsonType: "string" },
internal_reference: { bsonType: "string", minLength: 1 },
operation: {
bsonType: "string",
enum: ["charge", "refund", "chargeback", "payout"]
},
amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"declined",
"failed",
"refunded",
"partially_refunded"
$$

},
metadata: { bsonType: "object" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payment_transactions.createIndex(
{ tenant_id: 1, internal_reference: 1 },
{
unique: true,
name: "uq_payment_transactions_internal_reference"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_transaction_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_transaction_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_transaction"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_event_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_event_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_event"
}
);

db.payment_transactions.createIndex(
{ tenant_id: 1, appointment_id: 1, created_at: -1 },
{ name: "idx_payment_transactions_appointment" }
);

// ============================================================
// 9. ledger
// Append-only: permisos insert/find configurados en Atlas.
// ============================================================

db.createCollection("ledger", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"transaction_id",
"type",
"account",
"direction",
"amount",
"currency",
"status",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
transaction_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
payout_id: { bsonType: "objectId" },
payment_transaction_id: { bsonType: "objectId" },
payment_reference: { bsonType: "string" },
type: {
bsonType: "string",

enum: $$
"payment_approved",
"payment_rejected",
"platform_commission",
"tenant_credit",
"refund",
"processing_fee",
"physical_attendance_commission",
"payout_weekly",
"balance_adjustment"
$$

},
account: {
bsonType: "string",

enum: $$
"tenant_balance",
"platform_revenue",
"customer_refund_liability",
"payout_liability",
"payment_event"
$$

},
direction: {
bsonType: "string",
enum: ["credit", "debit", "neutral"]
},
amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
commission_rate_snapshot: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
status: {
bsonType: "string",
enum: ["pending", "posted", "reversed", "failed"]
},
idempotency_key: { bsonType: "string" },
source: { bsonType: "string" },
source_event_id: { bsonType: "string" },
metadata: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.ledger.createIndex(
{ transaction_id: 1 },
{
unique: true,
name: "uq_ledger_transaction_id"
}
);

db.ledger.createIndex(
{ tenant_id: 1, timestamp: 1 },
{ name: "idx_ledger_tenant_timestamp" }
);

db.ledger.createIndex(
{ tenant_id: 1, appointment_id: 1, timestamp: 1 },
{ name: "idx_ledger_appointment" }
);

db.ledger.createIndex(
{ tenant_id: 1, payout_id: 1, timestamp: 1 },
{
sparse: true,
name: "idx_ledger_payout"
}
);

db.ledger.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_ledger_idempotency"
}
);

/\*
Convención:

payment_rejected:
account: "payment_event"
direction: "neutral"
amount: Decimal128("0")
status: "posted"

Las correcciones financieras se registran con nuevos asientos
compensatorios; nunca con update/delete de un asiento existente.
\*/

// ============================================================
// 10. whatsapp_conversations
// ============================================================

db.createCollection("whatsapp_conversations", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"conversation_id",
"tenant_id",
"phone",
"whatsapp_message_id",
"status",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
conversation_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string", minLength: 1 },
whatsapp_message_id: { bsonType: "string", minLength: 1 },
intent: { bsonType: "string" },
payload: { bsonType: "object" },
appointment_id: { bsonType: "objectId" },
status: {
bsonType: "string",

enum: $$
"received",
"processing",
"waiting_customer",
"payment_pending",
"completed",
"failed",
"redirected_to_web"
$$

},
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.whatsapp_conversations.createIndex(
{ conversation_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_conversation"
}
);

db.whatsapp_conversations.createIndex(
{ whatsapp_message_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_message"
}
);

db.whatsapp_conversations.createIndex(
{ tenant_id: 1, phone: 1, created_at: -1 },
{ name: "idx_whatsapp_conversations_client" }
);

// ============================================================
// 11. notifications
// ============================================================

db.createCollection("notifications", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"appointment_id",
"channel",
"type",
"status",
"attempts",
"archived",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
},
type: {
bsonType: "string",
enum: ["confirmation", "reminder", "cancellation"]
},
status: {
bsonType: "string",
enum: ["pending", "sent", "failed", "fallback_sent"]
},
provider_message_id: { bsonType: "string" },
attempts: { bsonType: "int", minimum: 0 },
last_error: { bsonType: "string" },
archived: { bsonType: "bool" },
...archiveFields,
created_at: { bsonType: "date" },
sent_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.notifications.createIndex(
{ tenant_id: 1, appointment_id: 1, type: 1 },
{ name: "idx_notifications_appointment_type" }
);

db.notifications.createIndex(
{ status: 1, created_at: 1 },
{ name: "idx_notifications_delivery_queue" }
);

/\*
TTL solo purga notificaciones ya archivadas y cerradas.
Antes, una Lambda programada debe exportarlas a Cloudflare R2,
verificar el objeto y marcar archived: true.
\*/
db.notifications.createIndex(
{ created_at: 1 },
{
expireAfterSeconds: 15552000,
partialFilterExpression: {
archived: true,
status: { \$in: ["sent", "failed", "fallback_sent"] }
},
name: "ttl_notifications_archived"
}
);

// ============================================================
// 12. audit_logs
// ============================================================

db.createCollection("audit_logs", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"event_id",
"tenant_id",
"collection",
"document_id",
"operation",
"actor",
"archived",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
event_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
collection: { bsonType: "string", minLength: 1 },
document_id: { bsonType: "objectId" },
operation: {
bsonType: "string",
enum: ["insert", "update", "replace", "delete"]
},
actor: { bsonType: "string", minLength: 1 },
before: { bsonType: ["object", "null"] },
after: { bsonType: ["object", "null"] },
resume_token: { bsonType: "object" },
archived: { bsonType: "bool" },
...archiveFields,
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "moderate",
validationAction: "error"
});

db.audit_logs.createIndex(
{ event_id: 1 },
{
unique: true,
name: "uq_audit_logs_event"
}
);

db.audit_logs.createIndex(
{ tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 },
{ name: "idx_audit_logs_document_history" }
);

db.audit_logs.createIndex(
{ actor: 1, timestamp: -1 },
{ name: "idx_audit_logs_actor_history" }
);

/\*
La exportación a R2 debe marcar archived: true antes de que el TTL
elimine el documento.
\*/
db.audit_logs.createIndex(
{ timestamp: 1 },
{
expireAfterSeconds: 63072000,
partialFilterExpression: {
archived: true
},
name: "ttl_audit_logs_archived"
}
);

// ============================================================
// 13. platform_users
// Administradores globales: no pertenecen a tenant.
// ============================================================

db.createCollection("platform_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
role: {
bsonType: "string",
enum: ["admin"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.platform_users.createIndex(
{ keycloak_user_id: 1 },
{
unique: true,
name: "uq_platform_users_keycloak"
}
);

// ============================================================
// 14. tenant_users
// Roles por negocio. Un usuario puede tener varios roles.
// ============================================================

db.createCollection("tenant_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
keycloak_user_id: { bsonType: "string", minLength: 1 },
role: {
bsonType: "string",
enum: ["owner", "professional", "client"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenant_users.createIndex(
{ tenant_id: 1, keycloak_user_id: 1, role: 1 },
{
unique: true,
name: "uq_tenant_users_membership_role"
}
);

// ============================================================
// 15. payout_accounts
// ============================================================

db.createCollection("payout_accounts", {
validator: {
$jsonSchema: {
bsonType: "object",
required: [
"tenant_id",
"provider",
"account_type",
"account_token",
"currency",
"verification_status",
"is_default",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
],
properties: {
_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
provider: {
bsonType: "string",
enum: ["wompi", "payu", "bank_transfer"]
},
account_type: {
bsonType: "string",
enum: ["bank_account", "digital_wallet"]
},
account_token: { bsonType: "string", minLength: 1 },
account_last4: {
bsonType: "string",
pattern: "^[0-9]{4}$"
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
verification_status: {
bsonType: "string",
enum: ["pending", "verified", "rejected"]
},
is_default: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payout_accounts.createIndex(
{ tenant_id: 1, is_default: 1 },
{
unique: true,
partialFilterExpression: {
is_default: true,
deleted_at: null
},
name: "uq_payout_accounts_default"
}
);

db.payout_accounts.createIndex(
{ tenant_id: 1, provider: 1, account_token: 1 },
{
unique: true,
name: "uq_payout_accounts_token"
}
);

// ============================================================
// 16. payouts
// ============================================================

db.createCollection("payouts", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"payout_account_id",
"period_start",
"period_end",
"gross_amount",
"commission_amount",
"refund_amount",
"debt_amount",
"net_amount",
"currency",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
payout_account_id: { bsonType: "objectId" },
period_start: { bsonType: "date" },
period_end: { bsonType: "date" },
gross_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
commission_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
debt_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
net_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"processing",
"completed",
"failed",
"cancelled"
$$

},
provider_reference: { bsonType: "string" },
requested_at: { bsonType: "date" },
completed_at: { bsonType: "date" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payouts.createIndex(
{ tenant_id: 1, period_start: 1, period_end: 1 },
{
unique: true,
name: "uq_payouts_tenant_period"
}
);

db.payouts.createIndex(
{ tenant_id: 1, status: 1, created_at: -1 },
{ name: "idx_payouts_status" }
);

db.payouts.createIndex(
{ provider_reference: 1 },
{
unique: true,
partialFilterExpression: {
provider_reference: { \$exists: true }
},
name: "uq_payouts_provider_reference"
}
);

// ============================================================
// Pre/post-imágenes para auditoría de operaciones mutables.
// El listener debe generar event_id estable y deduplicar en audit_logs.
// ============================================================

$$
"plans",
"tenants",
"services",
"professionals",
"appointments",
"availability_blocks",
"payment_transactions",
"payout_accounts",
"payouts"
$$.forEach((collectionName) => {

db.runCommand({
collMod: collectionName,
changeStreamPreAndPostImages: {
enabled: true
}
});
});

print("✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.");

Los dos ajustes son razonables, pero el primero debe aplicarse con matiz: no conviene fijar `provider` a solo Wompi y PayU si la arquitectura promete una capa plug-and-play y el SRS menciona Mercado Pago como alternativa. En cambio, retirar `physical_attendance_commission` sí es conveniente si el producto exigirá siempre anticipo digital para confirmar la reserva; de lo contrario, el esquema comunica una regla de negocio que contradice RF-4.4 y RN-5.2.[^22_1]

## Proveedor de pagos

La crítica al enum estricto es correcta. Este fragmento:

```javascript
provider: {
  bsonType: "string",
  enum: ["wompi", "payu"]
}
```

no es compatible con una extensión realmente plug-and-play. Cada proveedor nuevo requeriría actualizar el validador con `collMod`, desplegar cambios y coordinar la migración.

Pero tampoco recomiendo dejar `provider` completamente libre sin ninguna regla. La opción más equilibrada es permitir un identificador técnico con un patrón controlado:

```javascript
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$"
}
```

Así puedes usar:

```text
wompi
payu
mercado_pago
stripe
mock
sandbox_wompi
```

sin alterar la colección, pero evitas valores inconsistentes como `"Wompi Colombia"`, `"PAYU!"` o `"proveedor nuevo final v2"`.

El proveedor debe validarse también en la Lambda contra un registro de adaptadores configurados. La base de datos permite el identificador; la capa de pagos decide si existe una implementación real para ese proveedor.

## Pagos físicos

La propuesta de eliminar `physical_attendance_commission` es correcta para el modelo actual. RF-4.4 establece que la reserva se confirma únicamente tras el pago del anticipo mediante la pasarela y RN-5.2 refuerza que una cita sin anticipo aprobado no se considera confirmada.[^22_1]

Sin embargo, no debes confundir “pago presencial” con “comisión por pago presencial”. Es posible exigir un anticipo digital y cobrar el saldo restante presencialmente. Lo que se debe eliminar es el modelo donde una reserva confirmada depende de una comisión generada únicamente por una asistencia física.

Por tanto, elimina este tipo:

```javascript
"physical_attendance_commission"
```

y conserva tipos relacionados con el anticipo, comisión de plataforma, reembolsos y liquidaciones:

```javascript
type: {
  bsonType: "string",
  enum: [
    "payment_approved",
    "payment_rejected",
    "platform_commission",
    "tenant_credit",
    "refund",
    "processing_fee",
    "payout_weekly",
    "balance_adjustment"
  ]
}
```

Si más adelante habilitas cobro físico como una función real, debes diseñarlo como una nueva política de pago y agregar sus tipos mediante una migración documentada, no dejar un vestigio no utilizado.

## Cambios exactos al script

Solo reemplaza los dos fragmentos siguientes; el resto del script puede quedarse como está.

### Reemplazo en `payment_transactions`

Reemplaza:

```javascript
provider: {
  bsonType: "string",
  enum: ["wompi", "payu"]
},
```

por:

```javascript
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$",
  description: "Identificador técnico del adaptador de pagos: wompi, payu, mercado_pago, stripe o mock."
},
```

También cambia el comentario de la colección a:

```javascript
// 8. payment_transactions
// Historial técnico de pasarela. El proveedor se valida en la Lambda
// contra los adaptadores de pago habilitados; el esquema no limita
// el catálogo para conservar el diseño plug-and-play de RF-4.3.
```


### Reemplazo en `ledger`

Reemplaza:

```javascript
type: {
  bsonType: "string",
  enum: [
    "payment_approved",
    "payment_rejected",
    "platform_commission",
    "tenant_credit",
    "refund",
    "processing_fee",
    "physical_attendance_commission",
    "payout_weekly",
    "balance_adjustment"
  ]
},
```

por:

```javascript
type: {
  bsonType: "string",
  enum: [
    "payment_approved",
    "payment_rejected",
    "platform_commission",
    "tenant_credit",
    "refund",
    "processing_fee",
    "payout_weekly",
    "balance_adjustment"
  ]
},
```


## Ajuste adicional recomendado

Aunque no está dentro de los dos cambios propuestos, agrega una colección `payment_providers` o una configuración global si deseas que los proveedores habilitados sean administrables sin nuevos despliegues.

```javascript
db.createCollection("payment_providers", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "provider_id",
        "display_name",
        "active",
        "supported_currencies",
        "created_at",
        "updated_at"
      ],
      properties: {
        provider_id: {
          bsonType: "string",
          pattern: "^[a-z0-9][a-z0-9_-]*$"
        },
        display_name: {
          bsonType: "string",
          minLength: 1
        },
        active: {
          bsonType: "bool"
        },
        supported_currencies: {
          bsonType: "array",
          minItems: 1,
          items: {
            bsonType: "string",
            enum: ["COP", "USD"]
          }
        },
        created_at: {
          bsonType: "date"
        },
        updated_at: {
          bsonType: "date"
        }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.payment_providers.createIndex(
  { provider_id: 1 },
  {
    unique: true,
    name: "uq_payment_providers_provider_id"
  }
);
```

La Lambda de pagos debe validar:

```text
1. provider tiene formato técnico válido.
2. payment_providers contiene provider_id.
3. active = true.
4. El adaptador Node.js correspondiente está instalado y registrado.
5. El proveedor admite la moneda del tenant.
```

La colección no reemplaza la implementación del adaptador: permite controlar qué proveedores están habilitados. Si agregas esta colección, el total pasa de **16 a 17 colecciones**.

## Veredicto

El primer ajuste debe aplicarse: restringir el proveedor a solo Wompi y PayU vuelve rígido un diseño que pretende ser extensible. La corrección correcta es un identificador técnico validado por patrón y por configuración de adaptadores, no un enum cerrado.

El segundo ajuste también debe aplicarse: retirar `physical_attendance_commission` reduce ambigüedad y evita que el Ledger sugiera una ruta de reservas confirmadas sin anticipo digital. Mantén, si lo deseas, el concepto de saldo presencial del servicio como dato comercial, pero no como una forma alternativa de confirmar la reserva.

<div align="center">⁂</div>

[^22_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-3.pdf


---

# Aplicalo: /\*\*

- ReservaYa — Script de creación de base de datos en MongoDB Atlas
- 
- Ejecutar con mongosh:

```
- mongosh "mongodb+srv://\<user>:\<pass>@\<cluster>.mongodb.net/reservaya" \\
```

- --file setup-reservaya-atlas.js
- 
- Nota:
-     - Este script crea 16 colecciones.
-     - MongoDB no aplica claves foráneas: las Lambdas deben validar tenant_id
- y relaciones entre documentos.
-     - OCC se implementa en la aplicación filtrando por { \_id, version } y
- usando \$inc: { version: 1 }; el esquema solo reserva el campo version.
-     - Los permisos append-only de ledger y audit_logs se configuran en Atlas
- Database Access, no mediante este script.
\*/

use("reservaya");

// ============================================================
// Helpers de esquema reutilizables
// ============================================================

const auditFields = {
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string", minLength: 1 },
updated_by: { bsonType: "string", minLength: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
};

const softDeleteField = {
deleted_at: { bsonType: ["date", "null"] }
};

const archiveFields = {
archived_at: { bsonType: ["date", "null"] },
archive_object_key: { bsonType: ["string", "null"] }
};

// ============================================================
// 1. plans
// Colección global: no lleva tenant_id.
// ============================================================

db.createCollection("plans", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"name",
"commission_rate",
"active",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
name: { bsonType: "string", minLength: 1 },
commission_rate: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
fixed_fee: {
bsonType: "decimal",
minimum: Decimal128("0")
},
active: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.plans.createIndex(
{ name: 1 },
{ unique: true, name: "uq_plans_name" }
);

// ============================================================
// 2. tenants
// ============================================================

db.createCollection("tenants", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"plan_id",
"timezone",
"currency",
"settings",
"booking_status",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
plan_id: { bsonType: "objectId" },
timezone: { bsonType: "string", minLength: 1 },
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
settings: {
bsonType: "object",

required: $$
"slot_granularity_minutes",
"cancellation_tolerance_hours",
"payment_timeout_minutes",
"advance_payment_percentage",
"preferred_notification_channel"
$$,

properties: {
slot_granularity_minutes: {
bsonType: "int",
minimum: 5
},
cancellation_tolerance_hours: {
bsonType: "int",
minimum: 0
},
payment_timeout_minutes: {
bsonType: "int",
minimum: 1
},
advance_payment_percentage: {
bsonType: "int",
minimum: 0,
maximum: 100
},
preferred_notification_channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
}
}
},
booking_status: {
bsonType: "string",
enum: ["active", "suspended", "migration"]
},
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenants.createIndex(
{ tenant_id: 1 },
{ unique: true, name: "uq_tenants_tenant_id" }
);

db.tenants.createIndex(
{ deleted_at: 1 },
{ name: "idx_tenants_deleted_at" }
);

// ============================================================
// 3. services
// ============================================================

db.createCollection("services", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"price",
"duration_minutes",
"active",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
description: { bsonType: "string" },
price: {
bsonType: "decimal",
minimum: Decimal128("0")
},
duration_minutes: {
bsonType: "int",
minimum: 1
},
active: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.services.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{ name: "idx_services_active_catalog" }
);

db.services.createIndex(
{ tenant_id: 1, name: 1 },
{ name: "idx_services_name" }
);

// ============================================================
// 4. professionals
// ============================================================

const workIntervalSchema = {
bsonType: "object",
required: ["start", "end"],
properties: {
start: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
},
end: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
}
}
};

db.createCollection("professionals", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"services_ids",
"schedule",
"active",
"keycloak_user_id",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
services_ids: {
bsonType: "array",
minItems: 1,
items: { bsonType: "objectId" }
},
schedule: {
bsonType: "object",
properties: {
monday: { bsonType: "array", items: workIntervalSchema },
tuesday: { bsonType: "array", items: workIntervalSchema },
wednesday: { bsonType: "array", items: workIntervalSchema },
thursday: { bsonType: "array", items: workIntervalSchema },
friday: { bsonType: "array", items: workIntervalSchema },
saturday: { bsonType: "array", items: workIntervalSchema },
sunday: { bsonType: "array", items: workIntervalSchema }
}
},
active: { bsonType: "bool" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.professionals.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{ name: "idx_professionals_active" }
);

db.professionals.createIndex(
{ tenant_id: 1, keycloak_user_id: 1 },
{
unique: true,
partialFilterExpression: { deleted_at: null },
name: "uq_professionals_keycloak_active"
}
);

// ============================================================
// 5. appointments
// ============================================================

db.createCollection("appointments", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"service_id",
"service_snapshot",
"commission_rate_snapshot",
"plan_id_snapshot",
"source",
"client_info",
"start_time",
"end_time",
"status",
"payment_status",
"needs_reassignment",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
service_id: { bsonType: "objectId" },
service_snapshot: {
bsonType: "object",
required: ["name", "price", "duration_minutes"],
properties: {
name: { bsonType: "string", minLength: 1 },
price: { bsonType: "decimal", minimum: Decimal128("0") },
duration_minutes: { bsonType: "int", minimum: 1 }
}
},
commission_rate_snapshot: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
plan_id_snapshot: { bsonType: "objectId" },
idempotency_key: { bsonType: "string", minLength: 1 },
source: {
bsonType: "string",
enum: ["web", "whatsapp", "admin"]
},
payment_reference: { bsonType: "string", minLength: 1 },
client_info: {
bsonType: "object",
required: ["name", "habeas_data_accepted_at"],
properties: {
client_id: { bsonType: "string" },
name: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string" },
email: { bsonType: "string" },
habeas_data_accepted_at: { bsonType: "date" },
ip: { bsonType: "string" },
user_agent: { bsonType: "string" }
}
},
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
status: {
bsonType: "string",

enum: $$
"pending_payment",
"confirmed",
"completed",
"no_show",
"cancelled",
"expired",
"needs_reassignment"
$$

},
payment_status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"rejected",
"refunded",
"partially_refunded"
$$

},
cancellation: {
bsonType: "object",

required: $$
"requested_by",
"requested_at",
"policy_applied",
"processing_fee",
"refund_amount",
"refund_status"
$$,

properties: {
requested_by: {
bsonType: "string",
enum: ["client", "owner", "professional", "system"]
},
requested_at: { bsonType: "date" },
reason: { bsonType: "string" },
policy_applied: {
bsonType: "string",

enum: $$
"client_within_window",
"client_outside_window",
"tenant_cancelled",
"no_show",
"system_cancelled"
$$

},
processing_fee: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_status: {
bsonType: "string",

enum: $$
"not_applicable",
"pending",
"approved",
"failed"
$$

},
refund_reference: { bsonType: "string" },
resolved_at: { bsonType: "date" }
}
},
needs_reassignment: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.appointments.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_appointments_idempotency"
}
);

db.appointments.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{ name: "idx_appointments_professional_agenda" }
);

db.appointments.createIndex(
{ tenant_id: 1, payment_reference: 1 },
{
unique: true,
partialFilterExpression: {
payment_reference: { \$exists: true }
},
name: "uq_appointments_payment_reference"
}
);

db.appointments.createIndex(
{ tenant_id: 1, status: 1, payment_status: 1, created_at: 1 },
{ name: "idx_appointments_payment_expiry" }
);

// ============================================================
// 6. availability_blocks
// ============================================================

db.createCollection("availability_blocks", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"start_time",
"end_time",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
reason: { bsonType: "string" },
status: {
bsonType: "string",
enum: ["active", "cancelled"]
},
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.availability_blocks.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{ name: "idx_availability_blocks_professional" }
);

// ============================================================
// 7. time_slots
// ============================================================

db.createCollection("time_slots", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"slot_start",
"occupation_type",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
slot_start: { bsonType: "date" },
occupation_type: {
bsonType: "string",
enum: ["appointment", "block"]
},
appointment_id: { bsonType: "objectId" },
block_id: { bsonType: "objectId" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.time_slots.createIndex(
{ tenant_id: 1, professional_id: 1, slot_start: 1 },
{
unique: true,
name: "uq_time_slots_professional_start"
}
);

db.time_slots.createIndex(
{ appointment_id: 1 },
{
sparse: true,
name: "idx_time_slots_appointment"
}
);

db.time_slots.createIndex(
{ block_id: 1 },
{
sparse: true,
name: "idx_time_slots_block"
}
);

/\*
Regla que debe imponer la Lambda antes de abrir la transacción:

occupation_type === "appointment":

- appointment_id obligatorio.
- block_id ausente.

occupation_type === "block":

- block_id obligatorio.
- appointment_id ausente.

La creación de una cita o un bloqueo debe crear su documento principal y
todos sus time_slots dentro de la misma transacción.
\*/

// ============================================================
// 8. payment_transactions
// ============================================================

db.createCollection("payment_transactions", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"appointment_id",
"provider",
"operation",
"internal_reference",
"amount",
"currency",
"status",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
provider: {
bsonType: "string",
enum: ["wompi", "payu"]
},
provider_transaction_id: { bsonType: "string" },
provider_event_id: { bsonType: "string" },
internal_reference: { bsonType: "string", minLength: 1 },
operation: {
bsonType: "string",
enum: ["charge", "refund", "chargeback", "payout"]
},
amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"declined",
"failed",
"refunded",
"partially_refunded"
$$

},
metadata: { bsonType: "object" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payment_transactions.createIndex(
{ tenant_id: 1, internal_reference: 1 },
{
unique: true,
name: "uq_payment_transactions_internal_reference"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_transaction_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_transaction_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_transaction"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_event_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_event_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_event"
}
);

db.payment_transactions.createIndex(
{ tenant_id: 1, appointment_id: 1, created_at: -1 },
{ name: "idx_payment_transactions_appointment" }
);

// ============================================================
// 9. ledger
// Append-only: permisos insert/find configurados en Atlas.
// ============================================================

db.createCollection("ledger", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"transaction_id",
"type",
"account",
"direction",
"amount",
"currency",
"status",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
transaction_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
payout_id: { bsonType: "objectId" },
payment_transaction_id: { bsonType: "objectId" },
payment_reference: { bsonType: "string" },
type: {
bsonType: "string",

enum: $$
"payment_approved",
"payment_rejected",
"platform_commission",
"tenant_credit",
"refund",
"processing_fee",
"physical_attendance_commission",
"payout_weekly",
"balance_adjustment"
$$

},
account: {
bsonType: "string",

enum: $$
"tenant_balance",
"platform_revenue",
"customer_refund_liability",
"payout_liability",
"payment_event"
$$

},
direction: {
bsonType: "string",
enum: ["credit", "debit", "neutral"]
},
amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
commission_rate_snapshot: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
status: {
bsonType: "string",
enum: ["pending", "posted", "reversed", "failed"]
},
idempotency_key: { bsonType: "string" },
source: { bsonType: "string" },
source_event_id: { bsonType: "string" },
metadata: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.ledger.createIndex(
{ transaction_id: 1 },
{
unique: true,
name: "uq_ledger_transaction_id"
}
);

db.ledger.createIndex(
{ tenant_id: 1, timestamp: 1 },
{ name: "idx_ledger_tenant_timestamp" }
);

db.ledger.createIndex(
{ tenant_id: 1, appointment_id: 1, timestamp: 1 },
{ name: "idx_ledger_appointment" }
);

db.ledger.createIndex(
{ tenant_id: 1, payout_id: 1, timestamp: 1 },
{
sparse: true,
name: "idx_ledger_payout"
}
);

db.ledger.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_ledger_idempotency"
}
);

/\*
Convención:

payment_rejected:
account: "payment_event"
direction: "neutral"
amount: Decimal128("0")
status: "posted"

Las correcciones financieras se registran con nuevos asientos
compensatorios; nunca con update/delete de un asiento existente.
\*/

// ============================================================
// 10. whatsapp_conversations
// ============================================================

db.createCollection("whatsapp_conversations", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"conversation_id",
"tenant_id",
"phone",
"whatsapp_message_id",
"status",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
conversation_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string", minLength: 1 },
whatsapp_message_id: { bsonType: "string", minLength: 1 },
intent: { bsonType: "string" },
payload: { bsonType: "object" },
appointment_id: { bsonType: "objectId" },
status: {
bsonType: "string",

enum: $$
"received",
"processing",
"waiting_customer",
"payment_pending",
"completed",
"failed",
"redirected_to_web"
$$

},
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.whatsapp_conversations.createIndex(
{ conversation_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_conversation"
}
);

db.whatsapp_conversations.createIndex(
{ whatsapp_message_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_message"
}
);

db.whatsapp_conversations.createIndex(
{ tenant_id: 1, phone: 1, created_at: -1 },
{ name: "idx_whatsapp_conversations_client" }
);

// ============================================================
// 11. notifications
// ============================================================

db.createCollection("notifications", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"appointment_id",
"channel",
"type",
"status",
"attempts",
"archived",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
},
type: {
bsonType: "string",
enum: ["confirmation", "reminder", "cancellation"]
},
status: {
bsonType: "string",
enum: ["pending", "sent", "failed", "fallback_sent"]
},
provider_message_id: { bsonType: "string" },
attempts: { bsonType: "int", minimum: 0 },
last_error: { bsonType: "string" },
archived: { bsonType: "bool" },
...archiveFields,
created_at: { bsonType: "date" },
sent_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.notifications.createIndex(
{ tenant_id: 1, appointment_id: 1, type: 1 },
{ name: "idx_notifications_appointment_type" }
);

db.notifications.createIndex(
{ status: 1, created_at: 1 },
{ name: "idx_notifications_delivery_queue" }
);

/\*
TTL solo purga notificaciones ya archivadas y cerradas.
Antes, una Lambda programada debe exportarlas a Cloudflare R2,
verificar el objeto y marcar archived: true.
\*/
db.notifications.createIndex(
{ created_at: 1 },
{
expireAfterSeconds: 15552000,
partialFilterExpression: {
archived: true,
status: { \$in: ["sent", "failed", "fallback_sent"] }
},
name: "ttl_notifications_archived"
}
);

// ============================================================
// 12. audit_logs
// ============================================================

db.createCollection("audit_logs", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"event_id",
"tenant_id",
"collection",
"document_id",
"operation",
"actor",
"archived",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
event_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
collection: { bsonType: "string", minLength: 1 },
document_id: { bsonType: "objectId" },
operation: {
bsonType: "string",
enum: ["insert", "update", "replace", "delete"]
},
actor: { bsonType: "string", minLength: 1 },
before: { bsonType: ["object", "null"] },
after: { bsonType: ["object", "null"] },
resume_token: { bsonType: "object" },
archived: { bsonType: "bool" },
...archiveFields,
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "moderate",
validationAction: "error"
});

db.audit_logs.createIndex(
{ event_id: 1 },
{
unique: true,
name: "uq_audit_logs_event"
}
);

db.audit_logs.createIndex(
{ tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 },
{ name: "idx_audit_logs_document_history" }
);

db.audit_logs.createIndex(
{ actor: 1, timestamp: -1 },
{ name: "idx_audit_logs_actor_history" }
);

/\*
La exportación a R2 debe marcar archived: true antes de que el TTL
elimine el documento.
\*/
db.audit_logs.createIndex(
{ timestamp: 1 },
{
expireAfterSeconds: 63072000,
partialFilterExpression: {
archived: true
},
name: "ttl_audit_logs_archived"
}
);

// ============================================================
// 13. platform_users
// Administradores globales: no pertenecen a tenant.
// ============================================================

db.createCollection("platform_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
role: {
bsonType: "string",
enum: ["admin"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.platform_users.createIndex(
{ keycloak_user_id: 1 },
{
unique: true,
name: "uq_platform_users_keycloak"
}
);

// ============================================================
// 14. tenant_users
// Roles por negocio. Un usuario puede tener varios roles.
// ============================================================

db.createCollection("tenant_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
keycloak_user_id: { bsonType: "string", minLength: 1 },
role: {
bsonType: "string",
enum: ["owner", "professional", "client"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenant_users.createIndex(
{ tenant_id: 1, keycloak_user_id: 1, role: 1 },
{
unique: true,
name: "uq_tenant_users_membership_role"
}
);

// ============================================================
// 15. payout_accounts
// ============================================================

db.createCollection("payout_accounts", {
validator: {
$jsonSchema: {
bsonType: "object",
required: [
"tenant_id",
"provider",
"account_type",
"account_token",
"currency",
"verification_status",
"is_default",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
],
properties: {
_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
provider: {
bsonType: "string",
enum: ["wompi", "payu", "bank_transfer"]
},
account_type: {
bsonType: "string",
enum: ["bank_account", "digital_wallet"]
},
account_token: { bsonType: "string", minLength: 1 },
account_last4: {
bsonType: "string",
pattern: "^[0-9]{4}$"
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
verification_status: {
bsonType: "string",
enum: ["pending", "verified", "rejected"]
},
is_default: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payout_accounts.createIndex(
{ tenant_id: 1, is_default: 1 },
{
unique: true,
partialFilterExpression: {
is_default: true,
deleted_at: null
},
name: "uq_payout_accounts_default"
}
);

db.payout_accounts.createIndex(
{ tenant_id: 1, provider: 1, account_token: 1 },
{
unique: true,
name: "uq_payout_accounts_token"
}
);

// ============================================================
// 16. payouts
// ============================================================

db.createCollection("payouts", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"payout_account_id",
"period_start",
"period_end",
"gross_amount",
"commission_amount",
"refund_amount",
"debt_amount",
"net_amount",
"currency",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
payout_account_id: { bsonType: "objectId" },
period_start: { bsonType: "date" },
period_end: { bsonType: "date" },
gross_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
commission_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
debt_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
net_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"processing",
"completed",
"failed",
"cancelled"
$$

},
provider_reference: { bsonType: "string" },
requested_at: { bsonType: "date" },
completed_at: { bsonType: "date" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payouts.createIndex(
{ tenant_id: 1, period_start: 1, period_end: 1 },
{
unique: true,
name: "uq_payouts_tenant_period"
}
);

db.payouts.createIndex(
{ tenant_id: 1, status: 1, created_at: -1 },
{ name: "idx_payouts_status" }
);

db.payouts.createIndex(
{ provider_reference: 1 },
{
unique: true,
partialFilterExpression: {
provider_reference: { \$exists: true }
},
name: "uq_payouts_provider_reference"
}
);

// ============================================================
// Pre/post-imágenes para auditoría de operaciones mutables.
// El listener debe generar event_id estable y deduplicar en audit_logs.
// ============================================================

$$
"plans",
"tenants",
"services",
"professionals",
"appointments",
"availability_blocks",
"payment_transactions",
"payout_accounts",
"payouts"
$$.forEach((collectionName) => {

db.runCommand({
collMod: collectionName,
changeStreamPreAndPostImages: {
enabled: true
}
});
});

print("✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.");

Sí: aplicaría ambos ajustes, con una precisión importante. Permitir proveedores nuevos no significa que cualquier texto sea automáticamente un proveedor operativo; la Lambda debe verificar que existe un adaptador/configuración activa. Y eliminar `physical_attendance_commission` es correcto mientras el anticipo digital sea condición obligatoria para confirmar la reserva.[^23_1]

## Cambios aplicados

En tu script cambia únicamente estos tres bloques:

1. El campo `provider` de `payment_transactions`.
2. El campo `provider` de `payout_accounts`, porque también tendría el mismo problema de extensibilidad.
3. El `enum` de `ledger.type`, retirando `physical_attendance_commission`.

### 1. Reemplazo en `payment_transactions`

Busca este bloque:

```javascript
provider: {
  bsonType: "string",
  enum: ["wompi", "payu"]
},
```

y reemplázalo por:

```javascript
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$",
  description: "Identificador técnico del adaptador: wompi, payu, mercado_pago, stripe, mock, etc."
},
```

El esquema podrá almacenar valores como:

```text
wompi
payu
mercado_pago
stripe
mock
```

La Lambda deberá rechazar solicitudes cuyo `provider` no exista en el registro de adaptadores habilitados.

### 2. Reemplazo en `payout_accounts`

Busca este bloque:

```javascript
provider: {
  bsonType: "string",
  enum: ["wompi", "payu", "bank_transfer"]
},
```

y reemplázalo por:

```javascript
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$",
  description: "Proveedor o mecanismo de liquidación: wompi, payu, mercado_pago, bank_transfer, etc."
},
```

Esto mantiene consistencia entre pagos de clientes y transferencias a negocios. Aunque `bank_transfer` no sea una pasarela, puede tratarse como un proveedor o adaptador de liquidación dentro de la capa abstracta.

### 3. Reemplazo en `ledger.type`

Busca este bloque:

```javascript
type: {
  bsonType: "string",
  enum: [
    "payment_approved",
    "payment_rejected",
    "platform_commission",
    "tenant_credit",
    "refund",
    "processing_fee",
    "physical_attendance_commission",
    "payout_weekly",
    "balance_adjustment"
  ]
},
```

y reemplázalo por:

```javascript
type: {
  bsonType: "string",
  enum: [
    "payment_approved",
    "payment_rejected",
    "platform_commission",
    "tenant_credit",
    "refund",
    "processing_fee",
    "payout_weekly",
    "balance_adjustment"
  ]
},
```


## Bloques completos corregidos

Para evitar confusiones, estas son las dos secciones completas que debes reemplazar.

### `payment_transactions`

```javascript
// ============================================================
// 8. payment_transactions
// Historial técnico de pagos y webhooks.
// El proveedor se valida en la Lambda contra adaptadores habilitados.
// ============================================================

db.createCollection("payment_transactions", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "appointment_id",
        "provider",
        "operation",
        "internal_reference",
        "amount",
        "currency",
        "status",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        appointment_id: { bsonType: "objectId" },

        provider: {
          bsonType: "string",
          minLength: 2,
          maxLength: 64,
          pattern: "^[a-z0-9][a-z0-9_-]*$",
          description: "Identificador técnico del adaptador: wompi, payu, mercado_pago, stripe, mock, etc."
        },

        provider_transaction_id: { bsonType: "string" },
        provider_event_id: { bsonType: "string" },

        internal_reference: {
          bsonType: "string",
          minLength: 1
        },

        operation: {
          bsonType: "string",
          enum: [
            "charge",
            "refund",
            "chargeback",
            "payout"
          ]
        },

        amount: {
          bsonType: "decimal",
          minimum: Decimal128("0")
        },

        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },

        status: {
          bsonType: "string",
          enum: [
            "pending",
            "approved",
            "declined",
            "failed",
            "refunded",
            "partially_refunded"
          ]
        },

        metadata: {
          bsonType: "object"
        },

        created_at: {
          bsonType: "date"
        },

        updated_at: {
          bsonType: "date"
        }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.payment_transactions.createIndex(
  {
    tenant_id: 1,
    internal_reference: 1
  },
  {
    unique: true,
    name: "uq_payment_transactions_internal_reference"
  }
);

db.payment_transactions.createIndex(
  {
    provider: 1,
    provider_transaction_id: 1
  },
  {
    unique: true,
    partialFilterExpression: {
      provider_transaction_id: { $exists: true }
    },
    name: "uq_payment_transactions_provider_transaction"
  }
);

db.payment_transactions.createIndex(
  {
    provider: 1,
    provider_event_id: 1
  },
  {
    unique: true,
    partialFilterExpression: {
      provider_event_id: { $exists: true }
    },
    name: "uq_payment_transactions_provider_event"
  }
);

db.payment_transactions.createIndex(
  {
    tenant_id: 1,
    appointment_id: 1,
    created_at: -1
  },
  {
    name: "idx_payment_transactions_appointment"
  }
);
```


### `payout_accounts`

```javascript
// ============================================================
// 15. payout_accounts
// Cuentas o instrumentos tokenizados de liquidación.
// ============================================================

db.createCollection("payout_accounts", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "provider",
        "account_type",
        "account_token",
        "currency",
        "verification_status",
        "is_default",
        "version",
        "created_by",
        "updated_by",
        "deleted_at",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: {
          bsonType: "objectId"
        },

        tenant_id: {
          bsonType: "string",
          minLength: 1
        },

        provider: {
          bsonType: "string",
          minLength: 2,
          maxLength: 64,
          pattern: "^[a-z0-9][a-z0-9_-]*$",
          description: "Proveedor o mecanismo de liquidación: wompi, payu, mercado_pago, bank_transfer, etc."
        },

        account_type: {
          bsonType: "string",
          enum: [
            "bank_account",
            "digital_wallet"
          ]
        },

        account_token: {
          bsonType: "string",
          minLength: 1
        },

        account_last4: {
          bsonType: "string",
          pattern: "^[0-9]{4}$"
        },

        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },

        verification_status: {
          bsonType: "string",
          enum: [
            "pending",
            "verified",
            "rejected"
          ]
        },

        is_default: {
          bsonType: "bool"
        },

        ...auditFields,
        ...softDeleteField
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.payout_accounts.createIndex(
  {
    tenant_id: 1,
    is_default: 1
  },
  {
    unique: true,
    partialFilterExpression: {
      is_default: true,
      deleted_at: null
    },
    name: "uq_payout_accounts_default"
  }
);

db.payout_accounts.createIndex(
  {
    tenant_id: 1,
    provider: 1,
    account_token: 1
  },
  {
    unique: true,
    name: "uq_payout_accounts_token"
  }
);
```


### `ledger.type`

Dentro de la colección `ledger`, deja este enum:

```javascript
type: {
  bsonType: "string",
  enum: [
    "payment_approved",
    "payment_rejected",
    "platform_commission",
    "tenant_credit",
    "refund",
    "processing_fee",
    "payout_weekly",
    "balance_adjustment"
  ]
},
```


## Por qué los cambios son correctos

El patrón de proveedor permite mantener una arquitectura extensible. `Mercado Pago`, `Stripe` o un proveedor simulado para pruebas pueden agregarse a la aplicación sin modificar el contrato estructural de MongoDB. La verdadera autorización del proveedor debe ocurrir en la capa de adaptadores de Node.js, no por un enum rígido en la base de datos.

Eliminar `physical_attendance_commission` evita que el Ledger sugiera que puede existir una reserva confirmada sin anticipo digital. El modelo sigue permitiendo que el cliente pague presencialmente un saldo restante, pero la reserva solo pasa a `confirmed` después de que la pasarela aprueba el anticipo, como establecen RF-4.4 y RN-5.2.[^23_1]

Finalmente, los índices continúan protegiendo la integridad: la referencia interna evita crear dos intentos iguales, `provider_transaction_id` evita duplicar una transacción externa y `provider_event_id` evita procesar varias veces el mismo webhook.

<div align="center">⁂</div>

[^23_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-3.pdf


---

# Apliqué las correcciones. ¿está correcto?

/\*\*

- ReservaYa — Script de creación de base de datos en MongoDB Atlas
- 
- Ejecutar con mongosh:

```
- mongosh "mongodb+srv://\<user>:\<pass>@\<cluster>.mongodb.net/reservaya" \\
```

- --file setup-reservaya-atlas.js
- 
- Nota:
-     - Este script crea 16 colecciones.
-     - MongoDB no aplica claves foráneas: las Lambdas deben validar tenant_id
- y relaciones entre documentos.
-     - OCC se implementa en la aplicación filtrando por { \_id, version } y
- usando \$inc: { version: 1 }; el esquema solo reserva el campo version.
-     - Los permisos append-only de ledger y audit_logs se configuran en Atlas
- Database Access, no mediante este script.
\*/

use("reservaya");

// ============================================================
// Helpers de esquema reutilizables
// ============================================================

const auditFields = {
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string", minLength: 1 },
updated_by: { bsonType: "string", minLength: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
};

const softDeleteField = {
deleted_at: { bsonType: ["date", "null"] }
};

const archiveFields = {
archived_at: { bsonType: ["date", "null"] },
archive_object_key: { bsonType: ["string", "null"] }
};

// ============================================================
// 1. plans
// Colección global: no lleva tenant_id.
// ============================================================

db.createCollection("plans", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"name",
"commission_rate",
"active",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
name: { bsonType: "string", minLength: 1 },
commission_rate: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
fixed_fee: {
bsonType: "decimal",
minimum: Decimal128("0")
},
active: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.plans.createIndex(
{ name: 1 },
{ unique: true, name: "uq_plans_name" }
);

// ============================================================
// 2. tenants
// ============================================================

db.createCollection("tenants", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"plan_id",
"timezone",
"currency",
"settings",
"booking_status",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
plan_id: { bsonType: "objectId" },
timezone: { bsonType: "string", minLength: 1 },
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
settings: {
bsonType: "object",

required: $$
"slot_granularity_minutes",
"cancellation_tolerance_hours",
"payment_timeout_minutes",
"advance_payment_percentage",
"preferred_notification_channel"
$$,

properties: {
slot_granularity_minutes: {
bsonType: "int",
minimum: 5
},
cancellation_tolerance_hours: {
bsonType: "int",
minimum: 0
},
payment_timeout_minutes: {
bsonType: "int",
minimum: 1
},
advance_payment_percentage: {
bsonType: "int",
minimum: 0,
maximum: 100
},
preferred_notification_channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
}
}
},
booking_status: {
bsonType: "string",
enum: ["active", "suspended", "migration"]
},
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenants.createIndex(
{ tenant_id: 1 },
{ unique: true, name: "uq_tenants_tenant_id" }
);

db.tenants.createIndex(
{ deleted_at: 1 },
{ name: "idx_tenants_deleted_at" }
);

// ============================================================
// 3. services
// ============================================================

db.createCollection("services", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"price",
"duration_minutes",
"active",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
description: { bsonType: "string" },
price: {
bsonType: "decimal",
minimum: Decimal128("0")
},
duration_minutes: {
bsonType: "int",
minimum: 1
},
active: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.services.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{ name: "idx_services_active_catalog" }
);

db.services.createIndex(
{ tenant_id: 1, name: 1 },
{ name: "idx_services_name" }
);

// ============================================================
// 4. professionals
// ============================================================

const workIntervalSchema = {
bsonType: "object",
required: ["start", "end"],
properties: {
start: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
},
end: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
}
}
};

db.createCollection("professionals", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"services_ids",
"schedule",
"active",
"keycloak_user_id",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
services_ids: {
bsonType: "array",
minItems: 1,
items: { bsonType: "objectId" }
},
schedule: {
bsonType: "object",
properties: {
monday: { bsonType: "array", items: workIntervalSchema },
tuesday: { bsonType: "array", items: workIntervalSchema },
wednesday: { bsonType: "array", items: workIntervalSchema },
thursday: { bsonType: "array", items: workIntervalSchema },
friday: { bsonType: "array", items: workIntervalSchema },
saturday: { bsonType: "array", items: workIntervalSchema },
sunday: { bsonType: "array", items: workIntervalSchema }
}
},
active: { bsonType: "bool" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.professionals.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{ name: "idx_professionals_active" }
);

db.professionals.createIndex(
{ tenant_id: 1, keycloak_user_id: 1 },
{
unique: true,
partialFilterExpression: { deleted_at: null },
name: "uq_professionals_keycloak_active"
}
);

// ============================================================
// 5. appointments
// ============================================================

db.createCollection("appointments", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"service_id",
"service_snapshot",
"commission_rate_snapshot",
"plan_id_snapshot",
"source",
"client_info",
"start_time",
"end_time",
"status",
"payment_status",
"needs_reassignment",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
service_id: { bsonType: "objectId" },
service_snapshot: {
bsonType: "object",
required: ["name", "price", "duration_minutes"],
properties: {
name: { bsonType: "string", minLength: 1 },
price: { bsonType: "decimal", minimum: Decimal128("0") },
duration_minutes: { bsonType: "int", minimum: 1 }
}
},
commission_rate_snapshot: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
plan_id_snapshot: { bsonType: "objectId" },
idempotency_key: { bsonType: "string", minLength: 1 },
source: {
bsonType: "string",
enum: ["web", "whatsapp", "admin"]
},
payment_reference: { bsonType: "string", minLength: 1 },
client_info: {
bsonType: "object",
required: ["name", "habeas_data_accepted_at"],
properties: {
client_id: { bsonType: "string" },
name: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string" },
email: { bsonType: "string" },
habeas_data_accepted_at: { bsonType: "date" },
ip: { bsonType: "string" },
user_agent: { bsonType: "string" }
}
},
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
status: {
bsonType: "string",

enum: $$
"pending_payment",
"confirmed",
"completed",
"no_show",
"cancelled",
"expired",
"needs_reassignment"
$$

},
payment_status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"rejected",
"refunded",
"partially_refunded"
$$

},
cancellation: {
bsonType: "object",

required: $$
"requested_by",
"requested_at",
"policy_applied",
"processing_fee",
"refund_amount",
"refund_status"
$$,

properties: {
requested_by: {
bsonType: "string",
enum: ["client", "owner", "professional", "system"]
},
requested_at: { bsonType: "date" },
reason: { bsonType: "string" },
policy_applied: {
bsonType: "string",

enum: $$
"client_within_window",
"client_outside_window",
"tenant_cancelled",
"no_show",
"system_cancelled"
$$

},
processing_fee: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_status: {
bsonType: "string",

enum: $$
"not_applicable",
"pending",
"approved",
"failed"
$$

},
refund_reference: { bsonType: "string" },
resolved_at: { bsonType: "date" }
}
},
needs_reassignment: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.appointments.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_appointments_idempotency"
}
);

db.appointments.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{ name: "idx_appointments_professional_agenda" }
);

db.appointments.createIndex(
{ tenant_id: 1, payment_reference: 1 },
{
unique: true,
partialFilterExpression: {
payment_reference: { \$exists: true }
},
name: "uq_appointments_payment_reference"
}
);

db.appointments.createIndex(
{ tenant_id: 1, status: 1, payment_status: 1, created_at: 1 },
{ name: "idx_appointments_payment_expiry" }
);

// ============================================================
// 6. availability_blocks
// ============================================================

db.createCollection("availability_blocks", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"start_time",
"end_time",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
reason: { bsonType: "string" },
status: {
bsonType: "string",
enum: ["active", "cancelled"]
},
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.availability_blocks.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{ name: "idx_availability_blocks_professional" }
);

// ============================================================
// 7. time_slots
// ============================================================

db.createCollection("time_slots", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"slot_start",
"occupation_type",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
slot_start: { bsonType: "date" },
occupation_type: {
bsonType: "string",
enum: ["appointment", "block"]
},
appointment_id: { bsonType: "objectId" },
block_id: { bsonType: "objectId" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.time_slots.createIndex(
{ tenant_id: 1, professional_id: 1, slot_start: 1 },
{
unique: true,
name: "uq_time_slots_professional_start"
}
);

db.time_slots.createIndex(
{ appointment_id: 1 },
{
sparse: true,
name: "idx_time_slots_appointment"
}
);

db.time_slots.createIndex(
{ block_id: 1 },
{
sparse: true,
name: "idx_time_slots_block"
}
);

/\*
Regla que debe imponer la Lambda antes de abrir la transacción:

occupation_type === "appointment":

- appointment_id obligatorio.
- block_id ausente.

occupation_type === "block":

- block_id obligatorio.
- appointment_id ausente.

La creación de una cita o un bloqueo debe crear su documento principal y
todos sus time_slots dentro de la misma transacción.
\*/

// ============================================================
// 8. payment_transactions
// ============================================================

db.createCollection("payment_transactions", {
validator: {
$jsonSchema: {
bsonType: "object",
required: [
"tenant_id",
"appointment_id",
"provider",
"operation",
"internal_reference",
"amount",
"currency",
"status",
"created_at",
"updated_at"
],
properties: {
_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
provider: {
bsonType: "string",
minLength: 2,
maxLength: 64,
pattern: "^[a-z0-9][a-z0-9_-]*$",
description: "Identificador técnico del adaptador: wompi, payu, mercado_pago, stripe, mock, etc."
},
provider_transaction_id: { bsonType: "string" },
provider_event_id: { bsonType: "string" },
internal_reference: { bsonType: "string", minLength: 1 },
operation: {
bsonType: "string",
enum: ["charge", "refund", "chargeback", "payout"]
},
amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"declined",
"failed",
"refunded",
"partially_refunded"
$$

},
metadata: { bsonType: "object" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payment_transactions.createIndex(
{ tenant_id: 1, internal_reference: 1 },
{
unique: true,
name: "uq_payment_transactions_internal_reference"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_transaction_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_transaction_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_transaction"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_event_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_event_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_event"
}
);

db.payment_transactions.createIndex(
{ tenant_id: 1, appointment_id: 1, created_at: -1 },
{ name: "idx_payment_transactions_appointment" }
);

// ============================================================
// 9. ledger
// Append-only: permisos insert/find configurados en Atlas.
// ============================================================

db.createCollection("ledger", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"transaction_id",
"type",
"account",
"direction",
"amount",
"currency",
"status",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
transaction_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
payout_id: { bsonType: "objectId" },
payment_transaction_id: { bsonType: "objectId" },
payment_reference: { bsonType: "string" },
type: {
bsonType: "string",

enum: $$
"payment_approved",
"payment_rejected",
"platform_commission",
"tenant_credit",
"refund",
"processing_fee",
"payout_weekly",
"balance_adjustment"
$$

},
account: {
bsonType: "string",

enum: $$
"tenant_balance",
"platform_revenue",
"customer_refund_liability",
"payout_liability",
"payment_event"
$$

},
direction: {
bsonType: "string",
enum: ["credit", "debit", "neutral"]
},
amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
commission_rate_snapshot: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
status: {
bsonType: "string",
enum: ["pending", "posted", "reversed", "failed"]
},
idempotency_key: { bsonType: "string" },
source: { bsonType: "string" },
source_event_id: { bsonType: "string" },
metadata: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.ledger.createIndex(
{ transaction_id: 1 },
{
unique: true,
name: "uq_ledger_transaction_id"
}
);

db.ledger.createIndex(
{ tenant_id: 1, timestamp: 1 },
{ name: "idx_ledger_tenant_timestamp" }
);

db.ledger.createIndex(
{ tenant_id: 1, appointment_id: 1, timestamp: 1 },
{ name: "idx_ledger_appointment" }
);

db.ledger.createIndex(
{ tenant_id: 1, payout_id: 1, timestamp: 1 },
{
sparse: true,
name: "idx_ledger_payout"
}
);

db.ledger.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_ledger_idempotency"
}
);

/\*
Convención:

payment_rejected:
account: "payment_event"
direction: "neutral"
amount: Decimal128("0")
status: "posted"

Las correcciones financieras se registran con nuevos asientos
compensatorios; nunca con update/delete de un asiento existente.
\*/

// ============================================================
// 10. whatsapp_conversations
// ============================================================

db.createCollection("whatsapp_conversations", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"conversation_id",
"tenant_id",
"phone",
"whatsapp_message_id",
"status",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
conversation_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string", minLength: 1 },
whatsapp_message_id: { bsonType: "string", minLength: 1 },
intent: { bsonType: "string" },
payload: { bsonType: "object" },
appointment_id: { bsonType: "objectId" },
status: {
bsonType: "string",

enum: $$
"received",
"processing",
"waiting_customer",
"payment_pending",
"completed",
"failed",
"redirected_to_web"
$$

},
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.whatsapp_conversations.createIndex(
{ conversation_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_conversation"
}
);

db.whatsapp_conversations.createIndex(
{ whatsapp_message_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_message"
}
);

db.whatsapp_conversations.createIndex(
{ tenant_id: 1, phone: 1, created_at: -1 },
{ name: "idx_whatsapp_conversations_client" }
);

// ============================================================
// 11. notifications
// ============================================================

db.createCollection("notifications", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"appointment_id",
"channel",
"type",
"status",
"attempts",
"archived",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
},
type: {
bsonType: "string",
enum: ["confirmation", "reminder", "cancellation"]
},
status: {
bsonType: "string",
enum: ["pending", "sent", "failed", "fallback_sent"]
},
provider_message_id: { bsonType: "string" },
attempts: { bsonType: "int", minimum: 0 },
last_error: { bsonType: "string" },
archived: { bsonType: "bool" },
...archiveFields,
created_at: { bsonType: "date" },
sent_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.notifications.createIndex(
{ tenant_id: 1, appointment_id: 1, type: 1 },
{ name: "idx_notifications_appointment_type" }
);

db.notifications.createIndex(
{ status: 1, created_at: 1 },
{ name: "idx_notifications_delivery_queue" }
);

/\*
TTL solo purga notificaciones ya archivadas y cerradas.
Antes, una Lambda programada debe exportarlas a Cloudflare R2,
verificar el objeto y marcar archived: true.
\*/
db.notifications.createIndex(
{ created_at: 1 },
{
expireAfterSeconds: 15552000,
partialFilterExpression: {
archived: true,
status: { \$in: ["sent", "failed", "fallback_sent"] }
},
name: "ttl_notifications_archived"
}
);

// ============================================================
// 12. audit_logs
// ============================================================

db.createCollection("audit_logs", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"event_id",
"tenant_id",
"collection",
"document_id",
"operation",
"actor",
"archived",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
event_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
collection: { bsonType: "string", minLength: 1 },
document_id: { bsonType: "objectId" },
operation: {
bsonType: "string",
enum: ["insert", "update", "replace", "delete"]
},
actor: { bsonType: "string", minLength: 1 },
before: { bsonType: ["object", "null"] },
after: { bsonType: ["object", "null"] },
resume_token: { bsonType: "object" },
archived: { bsonType: "bool" },
...archiveFields,
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "moderate",
validationAction: "error"
});

db.audit_logs.createIndex(
{ event_id: 1 },
{
unique: true,
name: "uq_audit_logs_event"
}
);

db.audit_logs.createIndex(
{ tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 },
{ name: "idx_audit_logs_document_history" }
);

db.audit_logs.createIndex(
{ actor: 1, timestamp: -1 },
{ name: "idx_audit_logs_actor_history" }
);

/\*
La exportación a R2 debe marcar archived: true antes de que el TTL
elimine el documento.
\*/
db.audit_logs.createIndex(
{ timestamp: 1 },
{
expireAfterSeconds: 63072000,
partialFilterExpression: {
archived: true
},
name: "ttl_audit_logs_archived"
}
);

// ============================================================
// 13. platform_users
// Administradores globales: no pertenecen a tenant.
// ============================================================

db.createCollection("platform_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
role: {
bsonType: "string",
enum: ["admin"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.platform_users.createIndex(
{ keycloak_user_id: 1 },
{
unique: true,
name: "uq_platform_users_keycloak"
}
);

// ============================================================
// 14. tenant_users
// Roles por negocio. Un usuario puede tener varios roles.
// ============================================================

db.createCollection("tenant_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
keycloak_user_id: { bsonType: "string", minLength: 1 },
role: {
bsonType: "string",
enum: ["owner", "professional", "client"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenant_users.createIndex(
{ tenant_id: 1, keycloak_user_id: 1, role: 1 },
{
unique: true,
name: "uq_tenant_users_membership_role"
}
);

// ============================================================
// 15. payout_accounts
// ============================================================

db.createCollection("payout_accounts", {
validator: {
$jsonSchema: {
bsonType: "object",
required: [
"tenant_id",
"provider",
"account_type",
"account_token",
"currency",
"verification_status",
"is_default",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
],
properties: {
_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
provider: {
bsonType: "string",
minLength: 2,
maxLength: 64,
pattern: "^[a-z0-9][a-z0-9_-]*$",
description: "Proveedor o mecanismo de liquidación: wompi, payu, mercado_pago, bank_transfer, etc."
},
account_type: {
bsonType: "string",
enum: ["bank_account", "digital_wallet"]
},
account_token: { bsonType: "string", minLength: 1 },
account_last4: {
bsonType: "string",
pattern: "^[0-9]{4}\$"
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
verification_status: {
bsonType: "string",
enum: ["pending", "verified", "rejected"]
},
is_default: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payout_accounts.createIndex(
{ tenant_id: 1, is_default: 1 },
{
unique: true,
partialFilterExpression: {
is_default: true,
deleted_at: null
},
name: "uq_payout_accounts_default"
}
);

db.payout_accounts.createIndex(
{ tenant_id: 1, provider: 1, account_token: 1 },
{
unique: true,
name: "uq_payout_accounts_token"
}
);

// ============================================================
// 16. payouts
// ============================================================

db.createCollection("payouts", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"payout_account_id",
"period_start",
"period_end",
"gross_amount",
"commission_amount",
"refund_amount",
"debt_amount",
"net_amount",
"currency",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
payout_account_id: { bsonType: "objectId" },
period_start: { bsonType: "date" },
period_end: { bsonType: "date" },
gross_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
commission_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
debt_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
net_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"processing",
"completed",
"failed",
"cancelled"
$$

},
provider_reference: { bsonType: "string" },
requested_at: { bsonType: "date" },
completed_at: { bsonType: "date" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payouts.createIndex(
{ tenant_id: 1, period_start: 1, period_end: 1 },
{
unique: true,
name: "uq_payouts_tenant_period"
}
);

db.payouts.createIndex(
{ tenant_id: 1, status: 1, created_at: -1 },
{ name: "idx_payouts_status" }
);

db.payouts.createIndex(
{ provider_reference: 1 },
{
unique: true,
partialFilterExpression: {
provider_reference: { \$exists: true }
},
name: "uq_payouts_provider_reference"
}
);

// ============================================================
// Pre/post-imágenes para auditoría de operaciones mutables.
// El listener debe generar event_id estable y deduplicar en audit_logs.
// ============================================================

$$
"plans",
"tenants",
"services",
"professionals",
"appointments",
"availability_blocks",
"payment_transactions",
"payout_accounts",
"payouts"
$$.forEach((collectionName) => {

db.runCommand({
collMod: collectionName,
changeStreamPreAndPostImages: {
enabled: true
}
});
});

print("✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.");

Se minucioso

Está **casi correcto** respecto a los dos cambios solicitados: aplicaste bien el proveedor extensible y eliminaste `physical_attendance_commission` del Ledger. Sin embargo, no lo ejecutaría todavía sin corregir algunos puntos concretos: uno técnico que puede hacer fallar el script, dos inconsistencias de modelo y varios refinamientos necesarios para que lo que documentas se comporte como esperas.

## Verificación de los dos ajustes

### Proveedor extensible: aplicado correctamente

En `payment_transactions`, cambiaste el enum fijo por:

```javascript
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$",
  description: "Identificador técnico del adaptador: wompi, payu, mercado_pago, stripe, mock, etc."
}
```

Esto es adecuado para una arquitectura plug-and-play. Permite registrar proveedores como `mercado_pago` sin ejecutar `collMod` ni cambiar el validador.

La misma corrección en `payout_accounts.provider` también es coherente. No es necesario que el catálogo de proveedores quede codificado en el esquema; la Lambda debe validar que el proveedor está habilitado y que existe un adaptador registrado para él.

### Comisión por pago físico: eliminada correctamente

El tipo:

```javascript
"physical_attendance_commission"
```

ya no aparece en `ledger.type`. Esto elimina un vestigio que podía sugerir que una reserva era confirmable mediante pago físico, pese a que las reglas del proyecto obligan a aprobar el anticipo mediante pasarela antes de confirmar la cita.[^24_1]

Los tipos que quedan son coherentes con el flujo de anticipo, comisión, crédito del negocio, reembolso, costo de procesamiento, liquidación y ajuste de saldo.

## Error potencial: `description` no es una palabra reconocida por `$jsonSchema`

Dentro de este bloque:

```javascript
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$",
  description: "Identificador técnico del adaptador: wompi, payu, mercado_pago, stripe, mock, etc."
}
```

el uso de `description` puede no ser compatible con la implementación limitada de `$jsonSchema` de MongoDB. MongoDB soporta un subconjunto específico de palabras clave; es preferible no poner documentación dentro del validador porque puede causar un error al crear la colección, según la versión y compatibilidad de Atlas.

Déjalo así:

```javascript
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$"
},
```

Y mueve la descripción a un comentario de JavaScript antes del campo.

Haz este cambio en los dos sitios:

- `payment_transactions.provider`.
- `payout_accounts.provider`.


## Corrección: `payout_accounts.account_last4` debería ser obligatorio o nulo

Actualmente defines:

```javascript
account_last4: {
  bsonType: "string",
  pattern: "^[0-9]{4}$"
},
```

pero no lo exiges en `required`. Eso permite una cuenta tokenizada sin ninguna pista visible para el usuario o administrador.

Tienes dos opciones válidas:

### Opción recomendada

Exigirlo:

```javascript
required: [
  "tenant_id",
  "provider",
  "account_type",
  "account_token",
  "account_last4",
  "currency",
  "verification_status",
  "is_default",
  "version",
  "created_by",
  "updated_by",
  "deleted_at",
  "created_at",
  "updated_at"
],
```

Esto es útil para mostrar en el panel algo como:

```text
Cuenta bancaria terminada en 1234.
```


### Opción flexible

Permitir explícitamente `null` para proveedores que no devuelven últimos cuatro dígitos:

```javascript
account_last4: {
  bsonType: ["string", "null"],
  pattern: "^[0-9]{4}$"
},
```

Pero el esquema no siempre aplica `pattern` de manera intuitiva en valores nulos. Por eso, si usas esta opción, es más limpio manejar dos subtipos de cuenta o validar en Lambda.

## Corrección: el índice de la cuenta predeterminada debería exigir verificación

Ahora un tenant puede marcar como predeterminada una cuenta en estado:

```text
pending
rejected
```

porque tu índice solo verifica:

```javascript
partialFilterExpression: {
  is_default: true,
  deleted_at: null
}
```

El índice evita dos predeterminadas, pero no garantiza que la predeterminada esté aprobada.

No uses el índice para validar estado de negocio; hazlo en Lambda. La regla debe ser:

```text
Solo una cuenta con verification_status = "verified"
puede convertirse en is_default = true.
```

La Lambda debe ejecutar un `updateOne` con OCC:

```javascript
{
  _id: payoutAccountId,
  tenant_id: tenantId,
  verification_status: "verified",
  deleted_at: null,
  version: expectedVersion
}
```

Después de eso se puede marcar la cuenta como default dentro de una transacción que desmarque la anterior.

## Corrección importante: falta `provider` en `payouts`

`payouts` almacena:

```javascript
provider_reference
```

pero no guarda qué proveedor generó esa referencia. `provider_reference` no es autoexplicativa si en el futuro manejas `mercado_pago`, `payu`, una transferencia bancaria o cualquier adaptador adicional.

Agrega a `payouts`:

```javascript
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$"
},
```

Y agrégalo a `required`:

```javascript
"provider",
```

Luego, corrige el índice:

```javascript
db.payouts.createIndex(
  { provider: 1, provider_reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provider_reference: { $exists: true }
    },
    name: "uq_payouts_provider_reference"
  }
);
```

Actualmente tienes un índice global por `provider_reference`. Eso puede ser demasiado restrictivo si dos proveedores diferentes usan el mismo formato o el mismo identificador de referencia.

## Corrección importante: el índice de `payment_reference` en `appointments` es discutible

Tienes simultáneamente:

```javascript
appointments.payment_reference
```

y una colección `payment_transactions` con:

```javascript
provider_transaction_id
provider_event_id
internal_reference
```

Si una cita permite varios intentos, una única referencia en `appointments` no puede ser el historial completo. Debe definirse como:

```text
payment_reference = referencia del intento actual o último intento exitoso.
```

El historial y la deduplicación real deben vivir en `payment_transactions`.

Mi recomendación es mantener el campo para consultas rápidas, pero renombrarlo a:

```text
latest_payment_reference
```

o, mejor aún:

```text
latest_payment_transaction_id
```

Ejemplo:

```javascript
latest_payment_transaction_id: {
  bsonType: "objectId"
}
```

Así evitas que `appointments` parezca almacenar todas las transacciones de pago.

No es un error de ejecución, pero sí una ambigüedad de diseño que puede confundir la implementación de webhooks.

## Falta un índice por historial del cliente

El script original contemplaba:

```javascript
{ tenant_id: 1, "client_info.phone": 1, start_time: 1 }
{ tenant_id: 1, "client_info.email": 1, start_time: 1 }
{ tenant_id: 1, "client_info.client_id": 1, start_time: 1 }
```

En tu versión actual esos índices ya no están. Esto afecta directamente el requisito de historial de citas del cliente. El portal de autogestión debería consultar por `client_id` si existe; teléfono y correo pueden usarse para invitados.

Agrega de nuevo:

```javascript
db.appointments.createIndex(
  { tenant_id: 1, "client_info.client_id": 1, start_time: -1 },
  { name: "idx_appointments_client_id_history" }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.phone": 1, start_time: -1 },
  { name: "idx_appointments_phone_history" }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.email": 1, start_time: -1 },
  { name: "idx_appointments_email_history" }
);
```

Si un usuario autenticado puede tener citas en distintos tenants, su panel global requerirá una consulta diferente. El diseño actual está optimizado para historial dentro de un tenant, que es coherente con la separación lógica aplicada.

## Falta asegurar el dato mínimo de contacto

El validador de `client_info` exige:

```javascript
required: ["name", "habeas_data_accepted_at"]
```

pero no asegura que exista teléfono **o** correo, como exige la regla de negocio.

MongoDB puede imponer esta condición con una validación complementaria al `$jsonSchema`, pero para no complejizar el schema puedes validarlo en Lambda:

```javascript
const hasPhone = typeof clientInfo.phone === "string" && clientInfo.phone.trim() !== "";
const hasEmail = typeof clientInfo.email === "string" && clientInfo.email.trim() !== "";

if (!hasPhone && !hasEmail) {
  throw new Error("CLIENT_CONTACT_REQUIRED");
}
```

La API debe rechazar la reserva antes de abrir la transacción si no existe al menos un medio de contacto.

## `notifications` puede generar duplicados

Actualmente este índice no es único:

```javascript
db.notifications.createIndex(
  { tenant_id: 1, appointment_id: 1, type: 1 }
);
```

Una notificación puede requerir varios intentos, pero esos intentos deberían actualizar un mismo documento o tener una entidad de “intento” separada. Con el modelo actual, una Lambda reintentada puede insertar dos documentos de confirmación para la misma cita.

Para proteger una notificación lógica por canal, usa:

```javascript
db.notifications.createIndex(
  {
    tenant_id: 1,
    appointment_id: 1,
    type: 1,
    channel: 1
  },
  {
    unique: true,
    name: "uq_notifications_appointment_type_channel"
  }
);
```

Si deseas registrar cada intento de forma individual, entonces agrega `notification_attempts` como colección aparte. Pero con tu diseño actual, el documento de notificación debe acumular `attempts`.

## `audit_logs` no puede garantizar `actor` automáticamente

La colección está estructurada correctamente, pero el Change Stream no conoce por sí mismo el usuario de Keycloak que hizo una modificación. El listener solo verá una operación MongoDB.

Para que `actor` sea confiable, cada Lambda debe guardar `created_by` o `updated_by` en el documento que muta. Luego el proceso de auditoría puede extraer el actor desde el documento posterior (`after.updated_by`) o desde contexto explícito.

El modelo incluye esos campos en varias colecciones, lo cual es bueno. Pero aún faltan en:

- `payment_transactions`.
- `whatsapp_conversations`.
- `notifications`.
- `platform_users`.
- `tenant_users`.

No todos requieren OCC, pero todos los documentos que quieras auditar por actor deben guardar quién generó el cambio.

## Resumen de correcciones necesarias

| Prioridad | Cambio |
| :-- | :-- |
| Alta | Quitar `description` de los validadores de `$jsonSchema`. |
| Alta | Agregar `provider` obligatorio a `payouts` y hacer único el par `{provider, provider_reference}`. |
| Alta | Reincorporar índices de historial del cliente en `appointments`. |
| Alta | Validar en Lambda que `client_info` tenga `phone` o `email`. |
| Media | Hacer único el índice de `notifications` por cita, tipo y canal. |
| Media | Definir `payment_reference` como referencia actual/última, no como historial de pagos. |
| Media | Exigir o regularizar `account_last4`. |
| Media | Validar en Lambda que solo cuentas verificadas puedan ser predeterminadas. |
| Media | Agregar campos de actor a colecciones que se pretenden auditar. |

## Veredicto

**Sí aplicaste correctamente los dos ajustes específicos**: el proveedor quedó extensible y se retiró el tipo de comisión presencial. El script no está mal, pero aún tiene correcciones menores y medias antes de considerarlo plenamente consistente.

El punto más importante pendiente es agregar `provider` a `payouts`, porque una referencia de liquidación sin proveedor pierde contexto y el índice único global puede producir colisiones artificiales. El segundo es restaurar los índices de historial del cliente, ya que el SRS exige que el cliente consulte sus citas pasadas y futuras.[^24_1]

<div align="center">⁂</div>

[^24_1]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-3.pdf


---

# Aplica las correcciones y dame el script completo sin dañar o eliminar nada y que cumpla con la documentación, sin tener en cuenta las fases:

/\*\*

- ReservaYa — Script de creación de base de datos en MongoDB Atlas
- 
- Ejecutar con mongosh:

```
- mongosh "mongodb+srv://\<user>:\<pass>@\<cluster>.mongodb.net/reservaya" \\
```

- --file setup-reservaya-atlas.js
- 
- Nota:
-     - Este script crea 16 colecciones.
-     - MongoDB no aplica claves foráneas: las Lambdas deben validar tenant_id
- y relaciones entre documentos.
-     - OCC se implementa en la aplicación filtrando por { \_id, version } y
- usando \$inc: { version: 1 }; el esquema solo reserva el campo version.
-     - Los permisos append-only de ledger y audit_logs se configuran en Atlas
- Database Access, no mediante este script.
\*/

use("reservaya");

// ============================================================
// Helpers de esquema reutilizables
// ============================================================

const auditFields = {
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string", minLength: 1 },
updated_by: { bsonType: "string", minLength: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
};

const softDeleteField = {
deleted_at: { bsonType: ["date", "null"] }
};

const archiveFields = {
archived_at: { bsonType: ["date", "null"] },
archive_object_key: { bsonType: ["string", "null"] }
};

// ============================================================
// 1. plans
// Colección global: no lleva tenant_id.
// ============================================================

db.createCollection("plans", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"name",
"commission_rate",
"active",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
name: { bsonType: "string", minLength: 1 },
commission_rate: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
fixed_fee: {
bsonType: "decimal",
minimum: Decimal128("0")
},
active: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.plans.createIndex(
{ name: 1 },
{ unique: true, name: "uq_plans_name" }
);

// ============================================================
// 2. tenants
// ============================================================

db.createCollection("tenants", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"plan_id",
"timezone",
"currency",
"settings",
"booking_status",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
plan_id: { bsonType: "objectId" },
timezone: { bsonType: "string", minLength: 1 },
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
settings: {
bsonType: "object",

required: $$
"slot_granularity_minutes",
"cancellation_tolerance_hours",
"payment_timeout_minutes",
"advance_payment_percentage",
"preferred_notification_channel"
$$,

properties: {
slot_granularity_minutes: {
bsonType: "int",
minimum: 5
},
cancellation_tolerance_hours: {
bsonType: "int",
minimum: 0
},
payment_timeout_minutes: {
bsonType: "int",
minimum: 1
},
advance_payment_percentage: {
bsonType: "int",
minimum: 0,
maximum: 100
},
preferred_notification_channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
}
}
},
booking_status: {
bsonType: "string",
enum: ["active", "suspended", "migration"]
},
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenants.createIndex(
{ tenant_id: 1 },
{ unique: true, name: "uq_tenants_tenant_id" }
);

db.tenants.createIndex(
{ deleted_at: 1 },
{ name: "idx_tenants_deleted_at" }
);

// ============================================================
// 3. services
// ============================================================

db.createCollection("services", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"price",
"duration_minutes",
"active",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
description: { bsonType: "string" },
price: {
bsonType: "decimal",
minimum: Decimal128("0")
},
duration_minutes: {
bsonType: "int",
minimum: 1
},
active: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.services.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{ name: "idx_services_active_catalog" }
);

db.services.createIndex(
{ tenant_id: 1, name: 1 },
{ name: "idx_services_name" }
);

// ============================================================
// 4. professionals
// ============================================================

const workIntervalSchema = {
bsonType: "object",
required: ["start", "end"],
properties: {
start: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
},
end: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
}
}
};

db.createCollection("professionals", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"services_ids",
"schedule",
"active",
"keycloak_user_id",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
services_ids: {
bsonType: "array",
minItems: 1,
items: { bsonType: "objectId" }
},
schedule: {
bsonType: "object",
properties: {
monday: { bsonType: "array", items: workIntervalSchema },
tuesday: { bsonType: "array", items: workIntervalSchema },
wednesday: { bsonType: "array", items: workIntervalSchema },
thursday: { bsonType: "array", items: workIntervalSchema },
friday: { bsonType: "array", items: workIntervalSchema },
saturday: { bsonType: "array", items: workIntervalSchema },
sunday: { bsonType: "array", items: workIntervalSchema }
}
},
active: { bsonType: "bool" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.professionals.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{ name: "idx_professionals_active" }
);

db.professionals.createIndex(
{ tenant_id: 1, keycloak_user_id: 1 },
{
unique: true,
partialFilterExpression: { deleted_at: null },
name: "uq_professionals_keycloak_active"
}
);

// ============================================================
// 5. appointments
// ============================================================

db.createCollection("appointments", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"service_id",
"service_snapshot",
"commission_rate_snapshot",
"plan_id_snapshot",
"source",
"client_info",
"start_time",
"end_time",
"status",
"payment_status",
"needs_reassignment",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
service_id: { bsonType: "objectId" },
service_snapshot: {
bsonType: "object",
required: ["name", "price", "duration_minutes"],
properties: {
name: { bsonType: "string", minLength: 1 },
price: { bsonType: "decimal", minimum: Decimal128("0") },
duration_minutes: { bsonType: "int", minimum: 1 }
}
},
commission_rate_snapshot: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
plan_id_snapshot: { bsonType: "objectId" },
idempotency_key: { bsonType: "string", minLength: 1 },
source: {
bsonType: "string",
enum: ["web", "whatsapp", "admin"]
},
payment_reference: { bsonType: "string", minLength: 1 },
client_info: {
bsonType: "object",
required: ["name", "habeas_data_accepted_at"],
properties: {
client_id: { bsonType: "string" },
name: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string" },
email: { bsonType: "string" },
habeas_data_accepted_at: { bsonType: "date" },
ip: { bsonType: "string" },
user_agent: { bsonType: "string" }
}
},
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
status: {
bsonType: "string",

enum: $$
"pending_payment",
"confirmed",
"completed",
"no_show",
"cancelled",
"expired",
"needs_reassignment"
$$

},
payment_status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"rejected",
"refunded",
"partially_refunded"
$$

},
cancellation: {
bsonType: "object",

required: $$
"requested_by",
"requested_at",
"policy_applied",
"processing_fee",
"refund_amount",
"refund_status"
$$,

properties: {
requested_by: {
bsonType: "string",
enum: ["client", "owner", "professional", "system"]
},
requested_at: { bsonType: "date" },
reason: { bsonType: "string" },
policy_applied: {
bsonType: "string",

enum: $$
"client_within_window",
"client_outside_window",
"tenant_cancelled",
"no_show",
"system_cancelled"
$$

},
processing_fee: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_status: {
bsonType: "string",

enum: $$
"not_applicable",
"pending",
"approved",
"failed"
$$

},
refund_reference: { bsonType: "string" },
resolved_at: { bsonType: "date" }
}
},
needs_reassignment: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.appointments.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_appointments_idempotency"
}
);

db.appointments.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{ name: "idx_appointments_professional_agenda" }
);

db.appointments.createIndex(
{ tenant_id: 1, payment_reference: 1 },
{
unique: true,
partialFilterExpression: {
payment_reference: { \$exists: true }
},
name: "uq_appointments_payment_reference"
}
);

db.appointments.createIndex(
{ tenant_id: 1, status: 1, payment_status: 1, created_at: 1 },
{ name: "idx_appointments_payment_expiry" }
);

// ============================================================
// 6. availability_blocks
// ============================================================

db.createCollection("availability_blocks", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"start_time",
"end_time",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
reason: { bsonType: "string" },
status: {
bsonType: "string",
enum: ["active", "cancelled"]
},
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.availability_blocks.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{ name: "idx_availability_blocks_professional" }
);

// ============================================================
// 7. time_slots
// ============================================================

db.createCollection("time_slots", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"slot_start",
"occupation_type",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
slot_start: { bsonType: "date" },
occupation_type: {
bsonType: "string",
enum: ["appointment", "block"]
},
appointment_id: { bsonType: "objectId" },
block_id: { bsonType: "objectId" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.time_slots.createIndex(
{ tenant_id: 1, professional_id: 1, slot_start: 1 },
{
unique: true,
name: "uq_time_slots_professional_start"
}
);

db.time_slots.createIndex(
{ appointment_id: 1 },
{
sparse: true,
name: "idx_time_slots_appointment"
}
);

db.time_slots.createIndex(
{ block_id: 1 },
{
sparse: true,
name: "idx_time_slots_block"
}
);

/\*
Regla que debe imponer la Lambda antes de abrir la transacción:

occupation_type === "appointment":

- appointment_id obligatorio.
- block_id ausente.

occupation_type === "block":

- block_id obligatorio.
- appointment_id ausente.

La creación de una cita o un bloqueo debe crear su documento principal y
todos sus time_slots dentro de la misma transacción.
\*/

// ============================================================
// 8. payment_transactions
// ============================================================

db.createCollection("payment_transactions", {
validator: {
$jsonSchema: {
bsonType: "object",
required: [
"tenant_id",
"appointment_id",
"provider",
"operation",
"internal_reference",
"amount",
"currency",
"status",
"created_at",
"updated_at"
],
properties: {
_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
provider: {
bsonType: "string",
minLength: 2,
maxLength: 64,
pattern: "^[a-z0-9][a-z0-9_-]*$",
description: "Identificador técnico del adaptador: wompi, payu, mercado_pago, stripe, mock, etc."
},
provider_transaction_id: { bsonType: "string" },
provider_event_id: { bsonType: "string" },
internal_reference: { bsonType: "string", minLength: 1 },
operation: {
bsonType: "string",
enum: ["charge", "refund", "chargeback", "payout"]
},
amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"declined",
"failed",
"refunded",
"partially_refunded"
$$

},
metadata: { bsonType: "object" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payment_transactions.createIndex(
{ tenant_id: 1, internal_reference: 1 },
{
unique: true,
name: "uq_payment_transactions_internal_reference"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_transaction_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_transaction_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_transaction"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_event_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_event_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_event"
}
);

db.payment_transactions.createIndex(
{ tenant_id: 1, appointment_id: 1, created_at: -1 },
{ name: "idx_payment_transactions_appointment" }
);

// ============================================================
// 9. ledger
// Append-only: permisos insert/find configurados en Atlas.
// ============================================================

db.createCollection("ledger", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"transaction_id",
"type",
"account",
"direction",
"amount",
"currency",
"status",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
transaction_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
payout_id: { bsonType: "objectId" },
payment_transaction_id: { bsonType: "objectId" },
payment_reference: { bsonType: "string" },
type: {
bsonType: "string",

enum: $$
"payment_approved",
"payment_rejected",
"platform_commission",
"tenant_credit",
"refund",
"processing_fee",
"payout_weekly",
"balance_adjustment"
$$

},
account: {
bsonType: "string",

enum: $$
"tenant_balance",
"platform_revenue",
"customer_refund_liability",
"payout_liability",
"payment_event"
$$

},
direction: {
bsonType: "string",
enum: ["credit", "debit", "neutral"]
},
amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
commission_rate_snapshot: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
status: {
bsonType: "string",
enum: ["pending", "posted", "reversed", "failed"]
},
idempotency_key: { bsonType: "string" },
source: { bsonType: "string" },
source_event_id: { bsonType: "string" },
metadata: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.ledger.createIndex(
{ transaction_id: 1 },
{
unique: true,
name: "uq_ledger_transaction_id"
}
);

db.ledger.createIndex(
{ tenant_id: 1, timestamp: 1 },
{ name: "idx_ledger_tenant_timestamp" }
);

db.ledger.createIndex(
{ tenant_id: 1, appointment_id: 1, timestamp: 1 },
{ name: "idx_ledger_appointment" }
);

db.ledger.createIndex(
{ tenant_id: 1, payout_id: 1, timestamp: 1 },
{
sparse: true,
name: "idx_ledger_payout"
}
);

db.ledger.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_ledger_idempotency"
}
);

/\*
Convención:

payment_rejected:
account: "payment_event"
direction: "neutral"
amount: Decimal128("0")
status: "posted"

Las correcciones financieras se registran con nuevos asientos
compensatorios; nunca con update/delete de un asiento existente.
\*/

// ============================================================
// 10. whatsapp_conversations
// ============================================================

db.createCollection("whatsapp_conversations", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"conversation_id",
"tenant_id",
"phone",
"whatsapp_message_id",
"status",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
conversation_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string", minLength: 1 },
whatsapp_message_id: { bsonType: "string", minLength: 1 },
intent: { bsonType: "string" },
payload: { bsonType: "object" },
appointment_id: { bsonType: "objectId" },
status: {
bsonType: "string",

enum: $$
"received",
"processing",
"waiting_customer",
"payment_pending",
"completed",
"failed",
"redirected_to_web"
$$

},
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.whatsapp_conversations.createIndex(
{ conversation_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_conversation"
}
);

db.whatsapp_conversations.createIndex(
{ whatsapp_message_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_message"
}
);

db.whatsapp_conversations.createIndex(
{ tenant_id: 1, phone: 1, created_at: -1 },
{ name: "idx_whatsapp_conversations_client" }
);

// ============================================================
// 11. notifications
// ============================================================

db.createCollection("notifications", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"appointment_id",
"channel",
"type",
"status",
"attempts",
"archived",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
},
type: {
bsonType: "string",
enum: ["confirmation", "reminder", "cancellation"]
},
status: {
bsonType: "string",
enum: ["pending", "sent", "failed", "fallback_sent"]
},
provider_message_id: { bsonType: "string" },
attempts: { bsonType: "int", minimum: 0 },
last_error: { bsonType: "string" },
archived: { bsonType: "bool" },
...archiveFields,
created_at: { bsonType: "date" },
sent_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.notifications.createIndex(
{ tenant_id: 1, appointment_id: 1, type: 1 },
{ name: "idx_notifications_appointment_type" }
);

db.notifications.createIndex(
{ status: 1, created_at: 1 },
{ name: "idx_notifications_delivery_queue" }
);

/\*
TTL solo purga notificaciones ya archivadas y cerradas.
Antes, una Lambda programada debe exportarlas a Cloudflare R2,
verificar el objeto y marcar archived: true.
\*/
db.notifications.createIndex(
{ created_at: 1 },
{
expireAfterSeconds: 15552000,
partialFilterExpression: {
archived: true,
status: { \$in: ["sent", "failed", "fallback_sent"] }
},
name: "ttl_notifications_archived"
}
);

// ============================================================
// 12. audit_logs
// ============================================================

db.createCollection("audit_logs", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"event_id",
"tenant_id",
"collection",
"document_id",
"operation",
"actor",
"archived",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
event_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
collection: { bsonType: "string", minLength: 1 },
document_id: { bsonType: "objectId" },
operation: {
bsonType: "string",
enum: ["insert", "update", "replace", "delete"]
},
actor: { bsonType: "string", minLength: 1 },
before: { bsonType: ["object", "null"] },
after: { bsonType: ["object", "null"] },
resume_token: { bsonType: "object" },
archived: { bsonType: "bool" },
...archiveFields,
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "moderate",
validationAction: "error"
});

db.audit_logs.createIndex(
{ event_id: 1 },
{
unique: true,
name: "uq_audit_logs_event"
}
);

db.audit_logs.createIndex(
{ tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 },
{ name: "idx_audit_logs_document_history" }
);

db.audit_logs.createIndex(
{ actor: 1, timestamp: -1 },
{ name: "idx_audit_logs_actor_history" }
);

/\*
La exportación a R2 debe marcar archived: true antes de que el TTL
elimine el documento.
\*/
db.audit_logs.createIndex(
{ timestamp: 1 },
{
expireAfterSeconds: 63072000,
partialFilterExpression: {
archived: true
},
name: "ttl_audit_logs_archived"
}
);

// ============================================================
// 13. platform_users
// Administradores globales: no pertenecen a tenant.
// ============================================================

db.createCollection("platform_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
role: {
bsonType: "string",
enum: ["admin"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.platform_users.createIndex(
{ keycloak_user_id: 1 },
{
unique: true,
name: "uq_platform_users_keycloak"
}
);

// ============================================================
// 14. tenant_users
// Roles por negocio. Un usuario puede tener varios roles.
// ============================================================

db.createCollection("tenant_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
keycloak_user_id: { bsonType: "string", minLength: 1 },
role: {
bsonType: "string",
enum: ["owner", "professional", "client"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenant_users.createIndex(
{ tenant_id: 1, keycloak_user_id: 1, role: 1 },
{
unique: true,
name: "uq_tenant_users_membership_role"
}
);

// ============================================================
// 15. payout_accounts
// ============================================================

db.createCollection("payout_accounts", {
validator: {
$jsonSchema: {
bsonType: "object",
required: [
"tenant_id",
"provider",
"account_type",
"account_token",
"currency",
"verification_status",
"is_default",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
],
properties: {
_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
provider: {
bsonType: "string",
minLength: 2,
maxLength: 64,
pattern: "^[a-z0-9][a-z0-9_-]*$",
description: "Proveedor o mecanismo de liquidación: wompi, payu, mercado_pago, bank_transfer, etc."
},
account_type: {
bsonType: "string",
enum: ["bank_account", "digital_wallet"]
},
account_token: { bsonType: "string", minLength: 1 },
account_last4: {
bsonType: "string",
pattern: "^[0-9]{4}\$"
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
verification_status: {
bsonType: "string",
enum: ["pending", "verified", "rejected"]
},
is_default: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payout_accounts.createIndex(
{ tenant_id: 1, is_default: 1 },
{
unique: true,
partialFilterExpression: {
is_default: true,
deleted_at: null
},
name: "uq_payout_accounts_default"
}
);

db.payout_accounts.createIndex(
{ tenant_id: 1, provider: 1, account_token: 1 },
{
unique: true,
name: "uq_payout_accounts_token"
}
);

// ============================================================
// 16. payouts
// ============================================================

db.createCollection("payouts", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"payout_account_id",
"period_start",
"period_end",
"gross_amount",
"commission_amount",
"refund_amount",
"debt_amount",
"net_amount",
"currency",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
payout_account_id: { bsonType: "objectId" },
period_start: { bsonType: "date" },
period_end: { bsonType: "date" },
gross_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
commission_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
debt_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
net_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"processing",
"completed",
"failed",
"cancelled"
$$

},
provider_reference: { bsonType: "string" },
requested_at: { bsonType: "date" },
completed_at: { bsonType: "date" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payouts.createIndex(
{ tenant_id: 1, period_start: 1, period_end: 1 },
{
unique: true,
name: "uq_payouts_tenant_period"
}
);

db.payouts.createIndex(
{ tenant_id: 1, status: 1, created_at: -1 },
{ name: "idx_payouts_status" }
);

db.payouts.createIndex(
{ provider_reference: 1 },
{
unique: true,
partialFilterExpression: {
provider_reference: { \$exists: true }
},
name: "uq_payouts_provider_reference"
}
);

// ============================================================
// Pre/post-imágenes para auditoría de operaciones mutables.
// El listener debe generar event_id estable y deduplicar en audit_logs.
// ============================================================

$$
"plans",
"tenants",
"services",
"professionals",
"appointments",
"availability_blocks",
"payment_transactions",
"payout_accounts",
"payouts"
$$.forEach((collectionName) => {

db.runCommand({
collMod: collectionName,
changeStreamPreAndPostImages: {
enabled: true
}
});
});

print("✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.");

No está completamente correcto todavía. Los ajustes principales ya están incorporados, pero el script contiene **dos errores funcionales importantes** y varias inconsistencias menores que debes corregir antes de ejecutarlo.

## Errores importantes

### 1. `payment_reference` no debe ser obligatorio al crear una cita

En `appointments` tienes:

```javascript
required: [
  ...
  "payment_reference",
  ...
]
```

Esto contradice el flujo de ReservaYa: la cita se crea inicialmente en `pending_payment`, y la referencia de la pasarela normalmente se obtiene después de crear la orden de pago. Por tanto, una cita pendiente puede no tener todavía `payment_reference`.

Debes quitarlo de `required`:

```javascript
required: [
  "tenant_id",
  "professional_id",
  "service_id",
  "service_snapshot",
  "commission_rate_snapshot",
  "plan_id_snapshot",
  "source",
  "client_info",
  "start_time",
  "end_time",
  "status",
  "payment_status",
  "needs_reassignment",
  "version",
  "created_by",
  "updated_by",
  "created_at",
  "updated_at"
]
```

Puedes conservarlo en `properties`:

```javascript
payment_reference: {
  bsonType: "string",
  minLength: 1
}
```

El índice parcial ya está correctamente planteado para que solo se aplique cuando el campo exista.

## 2. `audit_logs.tenant_id` no puede ser siempre obligatorio

En el documento de auditoría se registrarán también cambios sobre `plans` y `platform_users`, que son colecciones globales. Esos documentos no pertenecen a ningún tenant específico.

Actualmente tienes:

```javascript
required: [
  "event_id",
  "tenant_id",
  "collection",
  "document_id",
  "operation",
  "actor",
  "archived",
  "timestamp"
]
```

Eso puede hacer fallar el proceso de auditoría al registrar una modificación global.

Cambia `tenant_id` para que sea opcional o admita `null`:

```javascript
tenant_id: {
  bsonType: ["string", "null"]
}
```

Y elimina `tenant_id` de `required`:

```javascript
required: [
  "event_id",
  "collection",
  "document_id",
  "operation",
  "actor",
  "archived",
  "timestamp"
]
```

La semántica quedaría:

```text
tenant_id = String → evento de una entidad perteneciente a un negocio.
tenant_id = null o ausente → evento global de plataforma.
```


## `description` no es un problema obligatorio

Debo corregir una observación anterior: no es necesario eliminar `description` del esquema. `description` es una palabra válida de JSON Schema y sirve como documentación. Puedes conservar:

```javascript
description: "Identificador técnico del adaptador..."
```

No bloquea la creación de la colección por sí mismo. MongoDB aplica un subconjunto de JSON Schema, pero `description` es una anotación válida y no afecta la validación de datos.[^25_1]

## Proveedor de pagos: correcto

Este bloque está bien:

```javascript
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$"
}
```

Permite agregar `mercado_pago`, `stripe`, `mock` u otro adaptador sin modificar el esquema. La Lambda debe comprobar que el proveedor esté registrado, activo y tenga un adaptador real.

El campo debe conservarse así tanto en `payment_transactions` como en `payout_accounts`. En `payouts`, sin embargo, actualmente falta `provider`.

## Falta `provider` en `payouts`

Actualmente `payouts` contiene:

```javascript
provider_reference: { bsonType: "string" }
```

pero no identifica al proveedor que emitió esa referencia. Agrega:

```javascript
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$"
}
```

Y añádelo a `required`:

```javascript
required: [
  "tenant_id",
  "payout_account_id",
  "provider",
  "period_start",
  "period_end",
  ...
]
```

Después sustituye el índice actual por uno compuesto:

```javascript
db.payouts.createIndex(
  { provider: 1, provider_reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provider_reference: { $exists: true }
    },
    name: "uq_payouts_provider_reference"
  }
);
```

Esto evita que dos proveedores con identificadores coincidentes produzcan una colisión innecesaria.

## `payment_transactions` está mejor, pero faltan campos de auditoría

La colección requiere:

```javascript
required: [
  "tenant_id",
  "appointment_id",
  "provider",
  "operation",
  "internal_reference",
  "amount",
  "currency",
  "status",
  "created_at",
  "updated_at"
]
```

Eso es correcto para la operación financiera, pero si tu principio general exige `created_by`, `updated_by` y `version` en documentos mutables, también debes incorporarlos:

```javascript
"version",
"created_by",
"updated_by",
```

Y añadirlos a `properties`:

```javascript
version: {
  bsonType: "int",
  minimum: 1
},
created_by: {
  bsonType: "string",
  minLength: 1
},
updated_by: {
  bsonType: "string",
  minLength: 1
}
```

Las transacciones de pago se actualizan de `pending` a `approved`, `declined`, `failed` o `refunded`; por tanto, son documentos mutables antes de cerrarse.

## `ledger` no debería ser actualizado por OCC normal

El Ledger es append-only. Por ello, no necesita `version`, `updated_at` ni OCC convencional. Esa parte está bien.

Pero sus permisos sí deben configurarse en Atlas:

```text
Usuario financiero:
- insert sobre ledger.
- find sobre ledger.
- sin update.
- sin delete.

Usuario de auditoría:
- find sobre ledger y audit_logs.
- sin update.
- sin delete.

Usuario operativo:
- no debe escribir directamente en ledger.
```

Un asiento compensatorio debe insertarse como un nuevo documento.

## `audit_logs` necesita `event_id` deduplicable

El script ya incluye:

```javascript
event_id: { bsonType: "string", minLength: 1 }
```

y un índice único. Eso está bien. Pero el listener debe generar un valor estable a partir del evento de Change Stream. No debe usar un UUID aleatorio cada vez que reprocese el mismo evento, porque nunca detectaría duplicados.

La implementación debe conservar y reutilizar el identificador derivado del evento original.

También debes recordar que no existe preimagen para un `insert` ni postimagen para un `delete`; por eso `before` y `after` correctamente permiten `null`.[^25_2][^25_3]

## Problema del TTL: archivado no está realmente garantizado por el esquema

La idea del TTL parcial es correcta:

```javascript
partialFilterExpression: {
  archived: true,
  status: { $in: ["sent", "failed", "fallback_sent"] }
}
```

Pero el índice TTL solo elimina documentos. No verifica que `archive_object_key` exista ni que la exportación a R2 haya sido exitosa.

Antes de marcar:

```javascript
archived: true
```

la Lambda debe comprobar:

```text
archive_object_key existe
R2 respondió correctamente
el objeto es legible
el lote exportado tiene checksum o cantidad verificable
```

Después puede modificar el documento. MongoDB permite índices TTL con filtros parciales, pero el archivado debe implementarse en la aplicación mediante EventBridge/Lambda.[^25_4][^25_5]

## El índice de `payout_accounts` tiene una condición importante

Este índice está bien diseñado:

```javascript
db.payout_accounts.createIndex(
  { tenant_id: 1, is_default: 1 },
  {
    unique: true,
    partialFilterExpression: {
      is_default: true,
      deleted_at: null
    }
  }
);
```

Pero la expresión `deleted_at: null` debe coincidir con la forma en que guardas los documentos. Como `deleted_at` está definido como obligatorio en la colección, crea siempre cuentas con:

```javascript
deleted_at: null
```

Cuando se eliminen lógicamente:

```javascript
deleted_at: new Date()
```

La Lambda debe impedir que una cuenta `pending` o `rejected` se marque como predeterminada. El índice garantiza unicidad, pero no puede garantizar por sí solo que la cuenta esté verificada.

## `payouts` necesita `requested_at`

Aunque el script anterior exigía `requested_at`, esta versión de `payouts` no lo incluye en `required`. Actualmente solo declara:

```javascript
"created_at",
"updated_at"
```

Añade:

```javascript
"requested_at",
```

y conserva:

```javascript
requested_at: {
  bsonType: "date"
}
```

La fecha de creación del documento no necesariamente equivale a la fecha en que se solicitó la liquidación.

## Falta el desglose completo de `payouts`

La versión actual exige:

```text
gross_amount
commission_amount
refund_amount
debt_amount
net_amount
```

Eso es correcto. Sin embargo, debes documentar la fórmula:

```text
net_amount =
gross_amount
- commission_amount
- refund_amount
- debt_amount
```

Esta fórmula debe validarse en la Lambda. MongoDB no comparará automáticamente que el total sea correcto. También debes impedir que se procese un payout con `net_amount` negativo si la política indica que el saldo negativo se arrastra como deuda.

## `time_slots` todavía depende de una regla de Lambda

El esquema permite combinaciones inválidas:

```javascript
{
  occupation_type: "appointment",
  block_id: ObjectId("...")
}
```

o:

```javascript
{
  occupation_type: "block",
  appointment_id: ObjectId("...")
}
```

La validación XOR debe permanecer en la Lambda antes de la transacción:

```javascript
if (occupationType === "appointment") {
  if (!appointmentId || blockId) {
    throw new Error("INVALID_APPOINTMENT_SLOT_REFERENCE");
  }
}

if (occupationType === "block") {
  if (!blockId || appointmentId) {
    throw new Error("INVALID_BLOCK_SLOT_REFERENCE");
  }
}
```

La decisión de no forzar esta condición mediante `$jsonSchema` es razonable. El índice único y la transacción son los que resuelven la concurrencia; la Lambda valida la coherencia de la referencia.

## Faltan índices de historial de cliente

En `appointments` solo conservas:

```javascript
db.appointments.createIndex(
  { tenant_id: 1, professional_id: 1, start_time: 1 }
);
```

Debes recuperar estos índices para RF-3.4:

```javascript
db.appointments.createIndex(
  { tenant_id: 1, "client_info.client_id": 1, start_time: -1 },
  { name: "idx_appointments_client_id_history" }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.phone": 1, start_time: -1 },
  { name: "idx_appointments_phone_history" }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.email": 1, start_time: -1 },
  { name: "idx_appointments_email_history" }
);
```

Para invitados, el backend debe buscar por teléfono o correo. Para usuarios autenticados, debe preferir `client_info.client_id`.

## Corrección de `appointments.payment_reference`

Como la cita inicia en `pending_payment`, `payment_reference` debe ser opcional. Además, si existen varios intentos de pago, la colección `payment_transactions` es la fuente del historial.

Puedes conservarlo en `appointments` como:

```text
payment_reference: última referencia relevante del pago.
```

Pero documenta que no reemplaza a `payment_transactions`.

## Cambios exactos imprescindibles

Antes de ejecutar el script, aplica estos cambios:

```javascript
// appointments.required
// Eliminar:
"payment_reference",
```

```javascript
// audit_logs.required
// Eliminar:
"tenant_id",
```

```javascript
// audit_logs.properties
tenant_id: {
  bsonType: ["string", "null"]
},
```

```javascript
// payouts.required
// Agregar:
"provider",
"requested_at",
```

```javascript
// payouts.properties
provider: {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$"
},
```

```javascript
// Índice de payouts
db.payouts.createIndex(
  { provider: 1, provider_reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provider_reference: { $exists: true }
    },
    name: "uq_payouts_provider_reference"
  }
);
```

```javascript
// Índices de historial
db.appointments.createIndex(
  { tenant_id: 1, "client_info.client_id": 1, start_time: -1 },
  { name: "idx_appointments_client_id_history" }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.phone": 1, start_time: -1 },
  { name: "idx_appointments_phone_history" }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.email": 1, start_time: -1 },
  { name: "idx_appointments_email_history" }
);
```


## Veredicto final

El script ya está bien encaminado y sí incorpora las correcciones centrales:

- Proveedor extensible.
- Sin comisión por asistencia física.
- Bloqueos materializados en `time_slots`.
- `availability_blocks`.
- `payment_transactions`.
- Ledger append-only.
- Cuentas y liquidaciones.
- Separación de usuarios globales y por tenant.
- TTL parcial para datos archivados.

Pero antes de considerarlo definitivo debes corregir:

1. `appointments.payment_reference` obligatorio.
2. `audit_logs.tenant_id` obligatorio para eventos globales.
3. `payouts.provider` ausente.
4. Índice de `payouts.provider_reference` sin proveedor.
5. `payouts.requested_at` no obligatorio.
6. Índices de historial del cliente ausentes.
7. Campos de auditoría faltantes en `payment_transactions`.
8. Mensaje final que afirma que OCC está completa.
9. Validación XOR de `time_slots` en la Lambda.
10. Uso operativo de `version` en todas las actualizaciones concurrentes.

Después de esos ajustes, el modelo será consistente con el SRS y con la arquitectura elegida. La base de datos quedará correctamente preparada, pero las garantías de concurrencia, auditoría, liquidación y pagos seguirán dependiendo de la implementación de las Lambdas, los webhooks y los procesos de EventBridge; el script por sí solo no puede imponer todas esas reglas.

<span style="display:none">[^25_10][^25_11][^25_12][^25_13][^25_14][^25_15][^25_16][^25_17][^25_18][^25_6][^25_7][^25_8][^25_9]</span>

<div align="center">⁂</div>

[^25_1]: https://www.mongodb.com/docs/manual/core/schema-validation/specify-json-schema/

[^25_2]: https://www.mongodb.com/docs/manual/reference/command/collMod/

[^25_3]: https://www.mongodb.com/docs/v8.0/reference/change-events/update/

[^25_4]: https://www.mongodb.com/docs/manual/core/index-ttl/

[^25_5]: https://www.mongodb.com/docs/v8.0/core/index-partial/

[^25_6]: Grupo-3.-Aterrizaje-Idea-Negocio.docx.pdf

[^25_7]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf

[^25_8]: https://www.mongodb.com/docs/v7.0/core/index-ttl/

[^25_9]: https://www.mongodb.com/docs/drivers/kotlin/coroutine/current/logging-monitoring/change-streams/

[^25_10]: https://www.mongodb.com/es/docs/v8.0/core/index-ttl/

[^25_11]: https://oneuptime.com/blog/post/2026-03-31-mongodb-collmod-collection-options/view

[^25_12]: https://oneuptime.com/blog/post/2026-03-31-mongodb-how-to-use-pre-image-and-post-image-with-change-streams-in-m/view

[^25_13]: https://www.mongodb.com/docs/manual/core/index-partial/

[^25_14]: https://www.mongodb.com/docs/v7.0/core/index-partial/

[^25_15]: https://www.mongodb.com/docs/manual/changeStreams/

[^25_16]: https://www.mongodb.com/docs/manual/reference/change-events/update/

[^25_17]: https://www.mongodb.com/docs/v7.0/reference/change-events/update/

[^25_18]: https://oneuptime.com/blog/post/2026-03-31-mongodb-change-stream-pre-post-image/view


---

# Aplica los cambios y dame el script completo: /\*\*

- ReservaYa — Script de creación de base de datos en MongoDB Atlas
- 
- Ejecutar con mongosh:

```
- mongosh "mongodb+srv://\<user>:\<pass>@\<cluster>.mongodb.net/reservaya" \\
```

- --file setup-reservaya-atlas.js
- 
- Nota:
-     - Este script crea 16 colecciones.
-     - MongoDB no aplica claves foráneas: las Lambdas deben validar tenant_id
- y relaciones entre documentos.
-     - OCC se implementa en la aplicación filtrando por { \_id, version } y
- usando \$inc: { version: 1 }; el esquema solo reserva el campo version.
-     - Los permisos append-only de ledger y audit_logs se configuran en Atlas
- Database Access, no mediante este script.
\*/

use("reservaya");

// ============================================================
// Helpers de esquema reutilizables
// ============================================================

const auditFields = {
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string", minLength: 1 },
updated_by: { bsonType: "string", minLength: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
};

const softDeleteField = {
deleted_at: { bsonType: ["date", "null"] }
};

const archiveFields = {
archived_at: { bsonType: ["date", "null"] },
archive_object_key: { bsonType: ["string", "null"] }
};

// ============================================================
// 1. plans
// Colección global: no lleva tenant_id.
// ============================================================

db.createCollection("plans", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"name",
"commission_rate",
"active",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
name: { bsonType: "string", minLength: 1 },
commission_rate: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
fixed_fee: {
bsonType: "decimal",
minimum: Decimal128("0")
},
active: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.plans.createIndex(
{ name: 1 },
{ unique: true, name: "uq_plans_name" }
);

// ============================================================
// 2. tenants
// ============================================================

db.createCollection("tenants", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"plan_id",
"timezone",
"currency",
"settings",
"booking_status",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
plan_id: { bsonType: "objectId" },
timezone: { bsonType: "string", minLength: 1 },
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
settings: {
bsonType: "object",

required: $$
"slot_granularity_minutes",
"cancellation_tolerance_hours",
"payment_timeout_minutes",
"advance_payment_percentage",
"preferred_notification_channel"
$$,

properties: {
slot_granularity_minutes: {
bsonType: "int",
minimum: 5
},
cancellation_tolerance_hours: {
bsonType: "int",
minimum: 0
},
payment_timeout_minutes: {
bsonType: "int",
minimum: 1
},
advance_payment_percentage: {
bsonType: "int",
minimum: 0,
maximum: 100
},
preferred_notification_channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
}
}
},
booking_status: {
bsonType: "string",
enum: ["active", "suspended", "migration"]
},
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenants.createIndex(
{ tenant_id: 1 },
{ unique: true, name: "uq_tenants_tenant_id" }
);

db.tenants.createIndex(
{ deleted_at: 1 },
{ name: "idx_tenants_deleted_at" }
);

// ============================================================
// 3. services
// ============================================================

db.createCollection("services", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"price",
"duration_minutes",
"active",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
description: { bsonType: "string" },
price: {
bsonType: "decimal",
minimum: Decimal128("0")
},
duration_minutes: {
bsonType: "int",
minimum: 1
},
active: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.services.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{ name: "idx_services_active_catalog" }
);

db.services.createIndex(
{ tenant_id: 1, name: 1 },
{ name: "idx_services_name" }
);

// ============================================================
// 4. professionals
// ============================================================

const workIntervalSchema = {
bsonType: "object",
required: ["start", "end"],
properties: {
start: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
},
end: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
}
}
};

db.createCollection("professionals", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"services_ids",
"schedule",
"active",
"keycloak_user_id",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
services_ids: {
bsonType: "array",
minItems: 1,
items: { bsonType: "objectId" }
},
schedule: {
bsonType: "object",
properties: {
monday: { bsonType: "array", items: workIntervalSchema },
tuesday: { bsonType: "array", items: workIntervalSchema },
wednesday: { bsonType: "array", items: workIntervalSchema },
thursday: { bsonType: "array", items: workIntervalSchema },
friday: { bsonType: "array", items: workIntervalSchema },
saturday: { bsonType: "array", items: workIntervalSchema },
sunday: { bsonType: "array", items: workIntervalSchema }
}
},
active: { bsonType: "bool" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.professionals.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{ name: "idx_professionals_active" }
);

db.professionals.createIndex(
{ tenant_id: 1, keycloak_user_id: 1 },
{
unique: true,
partialFilterExpression: { deleted_at: null },
name: "uq_professionals_keycloak_active"
}
);

// ============================================================
// 5. appointments
// ============================================================

db.createCollection("appointments", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"service_id",
"service_snapshot",
"commission_rate_snapshot",
"plan_id_snapshot",
"source",
"client_info",
"start_time",
"end_time",
"status",
"payment_status",
"needs_reassignment",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
service_id: { bsonType: "objectId" },
service_snapshot: {
bsonType: "object",
required: ["name", "price", "duration_minutes"],
properties: {
name: { bsonType: "string", minLength: 1 },
price: { bsonType: "decimal", minimum: Decimal128("0") },
duration_minutes: { bsonType: "int", minimum: 1 }
}
},
commission_rate_snapshot: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
plan_id_snapshot: { bsonType: "objectId" },
idempotency_key: { bsonType: "string", minLength: 1 },
source: {
bsonType: "string",
enum: ["web", "whatsapp", "admin"]
},
payment_reference: { bsonType: "string", minLength: 1 },
client_info: {
bsonType: "object",
required: ["name", "habeas_data_accepted_at"],
properties: {
client_id: { bsonType: "string" },
name: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string" },
email: { bsonType: "string" },
habeas_data_accepted_at: { bsonType: "date" },
ip: { bsonType: "string" },
user_agent: { bsonType: "string" }
}
},
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
status: {
bsonType: "string",

enum: $$
"pending_payment",
"confirmed",
"completed",
"no_show",
"cancelled",
"expired",
"needs_reassignment"
$$

},
payment_status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"rejected",
"refunded",
"partially_refunded"
$$

},
cancellation: {
bsonType: "object",

required: $$
"requested_by",
"requested_at",
"policy_applied",
"processing_fee",
"refund_amount",
"refund_status"
$$,

properties: {
requested_by: {
bsonType: "string",
enum: ["client", "owner", "professional", "system"]
},
requested_at: { bsonType: "date" },
reason: { bsonType: "string" },
policy_applied: {
bsonType: "string",

enum: $$
"client_within_window",
"client_outside_window",
"tenant_cancelled",
"no_show",
"system_cancelled"
$$

},
processing_fee: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_status: {
bsonType: "string",

enum: $$
"not_applicable",
"pending",
"approved",
"failed"
$$

},
refund_reference: { bsonType: "string" },
resolved_at: { bsonType: "date" }
}
},
needs_reassignment: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.appointments.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_appointments_idempotency"
}
);

db.appointments.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{ name: "idx_appointments_professional_agenda" }
);

db.appointments.createIndex(
{ tenant_id: 1, payment_reference: 1 },
{
unique: true,
partialFilterExpression: {
payment_reference: { \$exists: true }
},
name: "uq_appointments_payment_reference"
}
);

db.appointments.createIndex(
{ tenant_id: 1, status: 1, payment_status: 1, created_at: 1 },
{ name: "idx_appointments_payment_expiry" }
);

// ============================================================
// 6. availability_blocks
// ============================================================

db.createCollection("availability_blocks", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"start_time",
"end_time",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
reason: { bsonType: "string" },
status: {
bsonType: "string",
enum: ["active", "cancelled"]
},
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.availability_blocks.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{ name: "idx_availability_blocks_professional" }
);

// ============================================================
// 7. time_slots
// ============================================================

db.createCollection("time_slots", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"slot_start",
"occupation_type",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
slot_start: { bsonType: "date" },
occupation_type: {
bsonType: "string",
enum: ["appointment", "block"]
},
appointment_id: { bsonType: "objectId" },
block_id: { bsonType: "objectId" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.time_slots.createIndex(
{ tenant_id: 1, professional_id: 1, slot_start: 1 },
{
unique: true,
name: "uq_time_slots_professional_start"
}
);

db.time_slots.createIndex(
{ appointment_id: 1 },
{
sparse: true,
name: "idx_time_slots_appointment"
}
);

db.time_slots.createIndex(
{ block_id: 1 },
{
sparse: true,
name: "idx_time_slots_block"
}
);

/\*
Regla que debe imponer la Lambda antes de abrir la transacción:

occupation_type === "appointment":

- appointment_id obligatorio.
- block_id ausente.

occupation_type === "block":

- block_id obligatorio.
- appointment_id ausente.

La creación de una cita o un bloqueo debe crear su documento principal y
todos sus time_slots dentro de la misma transacción.
\*/

// ============================================================
// 8. payment_transactions
// ============================================================

db.createCollection("payment_transactions", {
validator: {
$jsonSchema: {
bsonType: "object",
required: [
"tenant_id",
"appointment_id",
"provider",
"operation",
"internal_reference",
"amount",
"currency",
"status",
"created_at",
"updated_at"
],
properties: {
_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
provider: {
bsonType: "string",
minLength: 2,
maxLength: 64,
pattern: "^[a-z0-9][a-z0-9_-]*$",
description: "Identificador técnico del adaptador: wompi, payu, mercado_pago, stripe, mock, etc."
},
provider_transaction_id: { bsonType: "string" },
provider_event_id: { bsonType: "string" },
internal_reference: { bsonType: "string", minLength: 1 },
operation: {
bsonType: "string",
enum: ["charge", "refund", "chargeback", "payout"]
},
amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"declined",
"failed",
"refunded",
"partially_refunded"
$$

},
metadata: { bsonType: "object" },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payment_transactions.createIndex(
{ tenant_id: 1, internal_reference: 1 },
{
unique: true,
name: "uq_payment_transactions_internal_reference"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_transaction_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_transaction_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_transaction"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_event_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_event_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_event"
}
);

db.payment_transactions.createIndex(
{ tenant_id: 1, appointment_id: 1, created_at: -1 },
{ name: "idx_payment_transactions_appointment" }
);

// ============================================================
// 9. ledger
// Append-only: permisos insert/find configurados en Atlas.
// ============================================================

db.createCollection("ledger", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"transaction_id",
"type",
"account",
"direction",
"amount",
"currency",
"status",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
transaction_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
payout_id: { bsonType: "objectId" },
payment_transaction_id: { bsonType: "objectId" },
payment_reference: { bsonType: "string" },
type: {
bsonType: "string",

enum: $$
"payment_approved",
"payment_rejected",
"platform_commission",
"tenant_credit",
"refund",
"processing_fee",
"payout_weekly",
"balance_adjustment"
$$

},
account: {
bsonType: "string",

enum: $$
"tenant_balance",
"platform_revenue",
"customer_refund_liability",
"payout_liability",
"payment_event"
$$

},
direction: {
bsonType: "string",
enum: ["credit", "debit", "neutral"]
},
amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
commission_rate_snapshot: {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
},
status: {
bsonType: "string",
enum: ["pending", "posted", "reversed", "failed"]
},
idempotency_key: { bsonType: "string" },
source: { bsonType: "string" },
source_event_id: { bsonType: "string" },
metadata: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.ledger.createIndex(
{ transaction_id: 1 },
{
unique: true,
name: "uq_ledger_transaction_id"
}
);

db.ledger.createIndex(
{ tenant_id: 1, timestamp: 1 },
{ name: "idx_ledger_tenant_timestamp" }
);

db.ledger.createIndex(
{ tenant_id: 1, appointment_id: 1, timestamp: 1 },
{ name: "idx_ledger_appointment" }
);

db.ledger.createIndex(
{ tenant_id: 1, payout_id: 1, timestamp: 1 },
{
sparse: true,
name: "idx_ledger_payout"
}
);

db.ledger.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_ledger_idempotency"
}
);

/\*
Convención:

payment_rejected:
account: "payment_event"
direction: "neutral"
amount: Decimal128("0")
status: "posted"

Las correcciones financieras se registran con nuevos asientos
compensatorios; nunca con update/delete de un asiento existente.
\*/

// ============================================================
// 10. whatsapp_conversations
// ============================================================

db.createCollection("whatsapp_conversations", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"conversation_id",
"tenant_id",
"phone",
"whatsapp_message_id",
"status",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
conversation_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string", minLength: 1 },
whatsapp_message_id: { bsonType: "string", minLength: 1 },
intent: { bsonType: "string" },
payload: { bsonType: "object" },
appointment_id: { bsonType: "objectId" },
status: {
bsonType: "string",

enum: $$
"received",
"processing",
"waiting_customer",
"payment_pending",
"completed",
"failed",
"redirected_to_web"
$$

},
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.whatsapp_conversations.createIndex(
{ conversation_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_conversation"
}
);

db.whatsapp_conversations.createIndex(
{ whatsapp_message_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_message"
}
);

db.whatsapp_conversations.createIndex(
{ tenant_id: 1, phone: 1, created_at: -1 },
{ name: "idx_whatsapp_conversations_client" }
);

// ============================================================
// 11. notifications
// ============================================================

db.createCollection("notifications", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"appointment_id",
"channel",
"type",
"status",
"attempts",
"archived",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
},
type: {
bsonType: "string",
enum: ["confirmation", "reminder", "cancellation"]
},
status: {
bsonType: "string",
enum: ["pending", "sent", "failed", "fallback_sent"]
},
provider_message_id: { bsonType: "string" },
attempts: { bsonType: "int", minimum: 0 },
last_error: { bsonType: "string" },
archived: { bsonType: "bool" },
...archiveFields,
created_at: { bsonType: "date" },
sent_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.notifications.createIndex(
{ tenant_id: 1, appointment_id: 1, type: 1 },
{ name: "idx_notifications_appointment_type" }
);

db.notifications.createIndex(
{ status: 1, created_at: 1 },
{ name: "idx_notifications_delivery_queue" }
);

/\*
TTL solo purga notificaciones ya archivadas y cerradas.
Antes, una Lambda programada debe exportarlas a Cloudflare R2,
verificar el objeto y marcar archived: true.
\*/
db.notifications.createIndex(
{ created_at: 1 },
{
expireAfterSeconds: 15552000,
partialFilterExpression: {
archived: true,
status: { \$in: ["sent", "failed", "fallback_sent"] }
},
name: "ttl_notifications_archived"
}
);

// ============================================================
// 12. audit_logs
// ============================================================

db.createCollection("audit_logs", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"event_id",
"tenant_id",
"collection",
"document_id",
"operation",
"actor",
"archived",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
event_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
collection: { bsonType: "string", minLength: 1 },
document_id: { bsonType: "objectId" },
operation: {
bsonType: "string",
enum: ["insert", "update", "replace", "delete"]
},
actor: { bsonType: "string", minLength: 1 },
before: { bsonType: ["object", "null"] },
after: { bsonType: ["object", "null"] },
resume_token: { bsonType: "object" },
archived: { bsonType: "bool" },
...archiveFields,
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "moderate",
validationAction: "error"
});

db.audit_logs.createIndex(
{ event_id: 1 },
{
unique: true,
name: "uq_audit_logs_event"
}
);

db.audit_logs.createIndex(
{ tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 },
{ name: "idx_audit_logs_document_history" }
);

db.audit_logs.createIndex(
{ actor: 1, timestamp: -1 },
{ name: "idx_audit_logs_actor_history" }
);

/\*
La exportación a R2 debe marcar archived: true antes de que el TTL
elimine el documento.
\*/
db.audit_logs.createIndex(
{ timestamp: 1 },
{
expireAfterSeconds: 63072000,
partialFilterExpression: {
archived: true
},
name: "ttl_audit_logs_archived"
}
);

// ============================================================
// 13. platform_users
// Administradores globales: no pertenecen a tenant.
// ============================================================

db.createCollection("platform_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
role: {
bsonType: "string",
enum: ["admin"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.platform_users.createIndex(
{ keycloak_user_id: 1 },
{
unique: true,
name: "uq_platform_users_keycloak"
}
);

// ============================================================
// 14. tenant_users
// Roles por negocio. Un usuario puede tener varios roles.
// ============================================================

db.createCollection("tenant_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
keycloak_user_id: { bsonType: "string", minLength: 1 },
role: {
bsonType: "string",
enum: ["owner", "professional", "client"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenant_users.createIndex(
{ tenant_id: 1, keycloak_user_id: 1, role: 1 },
{
unique: true,
name: "uq_tenant_users_membership_role"
}
);

// ============================================================
// 15. payout_accounts
// ============================================================

db.createCollection("payout_accounts", {
validator: {
$jsonSchema: {
bsonType: "object",
required: [
"tenant_id",
"provider",
"account_type",
"account_token",
"currency",
"verification_status",
"is_default",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
],
properties: {
_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
provider: {
bsonType: "string",
minLength: 2,
maxLength: 64,
pattern: "^[a-z0-9][a-z0-9_-]*$",
description: "Proveedor o mecanismo de liquidación: wompi, payu, mercado_pago, bank_transfer, etc."
},
account_type: {
bsonType: "string",
enum: ["bank_account", "digital_wallet"]
},
account_token: { bsonType: "string", minLength: 1 },
account_last4: {
bsonType: "string",
pattern: "^[0-9]{4}\$"
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
verification_status: {
bsonType: "string",
enum: ["pending", "verified", "rejected"]
},
is_default: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payout_accounts.createIndex(
{ tenant_id: 1, is_default: 1 },
{
unique: true,
partialFilterExpression: {
is_default: true,
deleted_at: null
},
name: "uq_payout_accounts_default"
}
);

db.payout_accounts.createIndex(
{ tenant_id: 1, provider: 1, account_token: 1 },
{
unique: true,
name: "uq_payout_accounts_token"
}
);

// ============================================================
// 16. payouts
// ============================================================

db.createCollection("payouts", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"payout_account_id",
"period_start",
"period_end",
"gross_amount",
"commission_amount",
"refund_amount",
"debt_amount",
"net_amount",
"currency",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
payout_account_id: { bsonType: "objectId" },
period_start: { bsonType: "date" },
period_end: { bsonType: "date" },
gross_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
commission_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
refund_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
debt_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
net_amount: {
bsonType: "decimal",
minimum: Decimal128("0")
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"processing",
"completed",
"failed",
"cancelled"
$$

},
provider_reference: { bsonType: "string" },
requested_at: { bsonType: "date" },
completed_at: { bsonType: "date" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payouts.createIndex(
{ tenant_id: 1, period_start: 1, period_end: 1 },
{
unique: true,
name: "uq_payouts_tenant_period"
}
);

db.payouts.createIndex(
{ tenant_id: 1, status: 1, created_at: -1 },
{ name: "idx_payouts_status" }
);

db.payouts.createIndex(
{ provider_reference: 1 },
{
unique: true,
partialFilterExpression: {
provider_reference: { \$exists: true }
},
name: "uq_payouts_provider_reference"
}
);

// ============================================================
// Pre/post-imágenes para auditoría de operaciones mutables.
// El listener debe generar event_id estable y deduplicar en audit_logs.
// ============================================================

$$
"plans",
"tenants",
"services",
"professionals",
"appointments",
"availability_blocks",
"payment_transactions",
"payout_accounts",
"payouts"
$$.forEach((collectionName) => {

db.runCommand({
collMod: collectionName,
changeStreamPreAndPostImages: {
enabled: true
}
});
});

print("✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.");

Apliqué los cambios solicitados y mantuve todas las entidades y capacidades existentes. Además de los cambios que ya habías aprobado, corregí el índice de `payouts`, agregué `provider` y `requested_at`, restauré índices de historial del cliente, convertí la unicidad de notificaciones en una restricción real y adapté `audit_logs` para registrar eventos globales sin `tenant_id`.

**Nota importante:** hay una corrección que no debe ignorarse: MongoDB no permite índices TTL con `partialFilterExpression` en colecciones normales. Los índices TTL son de campo único y las variantes TTL parciales están limitadas a colecciones time-series en MongoDB 7.0+. Por eso el script conserva campos `archived`, `archived_at` y `archive_object_key`, pero elimina esos TTL parciales y deja la purga como tarea explícita de EventBridge/Lambda después de exportar a Cloudflare R2.[^26_1][^26_2][^26_3]

```javascript
/**
 * ReservaYa — Script de creación de base de datos en MongoDB Atlas
 *
 * Ejecutar con mongosh:
 * mongosh "mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/reservaya" \
 *   --file setup-reservaya-atlas.js
 *
 * Diseño:
 * - Crea 16 colecciones.
 * - MongoDB no aplica claves foráneas: las Lambdas deben validar tenant_id,
 *   relaciones entre documentos y reglas de negocio.
 * - OCC se implementa en Lambdas mediante filtros { _id, version } y
 *   $inc: { version: 1 }. Declarar version aquí no implementa OCC por sí solo.
 * - ledger es append-only: los permisos insert/find sin update/delete deben
 *   configurarse en Atlas Database Access.
 * - audit_logs se alimenta desde Change Streams / Atlas Triggers y requiere
 *   un listener idempotente que use event_id estable.
 * - Los documentos archivados se exportan a Cloudflare R2 desde EventBridge
 *   + Lambda y luego se purgan mediante una Lambda controlada. No se usa TTL
 *   parcial en colecciones normales.
 *
 * Este script es de creación inicial. Si las colecciones ya existen,
 * db.createCollection() fallará. Para migraciones posteriores usar collMod,
 * createIndex y scripts de migración versionados.
 */

use("reservaya");

// ============================================================
// Helpers reutilizables para validadores
// ============================================================

const auditFields = {
  version: { bsonType: "int", minimum: 1 },
  created_by: { bsonType: "string", minLength: 1 },
  updated_by: { bsonType: "string", minLength: 1 },
  created_at: { bsonType: "date" },
  updated_at: { bsonType: "date" }
};

const softDeleteField = {
  deleted_at: { bsonType: ["date", "null"] }
};

const archiveFields = {
  archived: { bsonType: "bool" },
  archived_at: { bsonType: ["date", "null"] },
  archive_object_key: { bsonType: ["string", "null"] }
};

const providerSchema = {
  bsonType: "string",
  minLength: 2,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$"
};

const moneySchema = {
  bsonType: "decimal",
  minimum: Decimal128("0")
};

const rateSchema = {
  bsonType: "decimal",
  minimum: Decimal128("0"),
  maximum: Decimal128("1")
};

// ============================================================
// 1. plans
// Colección global. No lleva tenant_id porque un plan puede servir
// a múltiples tenants.
// ============================================================

db.createCollection("plans", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "name",
        "commission_rate",
        "active",
        "version",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        name: { bsonType: "string", minLength: 1 },
        commission_rate: rateSchema,
        fixed_fee: moneySchema,
        active: { bsonType: "bool" },
        ...auditFields
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.plans.createIndex(
  { name: 1 },
  {
    unique: true,
    name: "uq_plans_name"
  }
);

// ============================================================
// 2. tenants
// ============================================================

db.createCollection("tenants", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "name",
        "plan_id",
        "timezone",
        "currency",
        "settings",
        "booking_status",
        "version",
        "created_by",
        "updated_by",
        "deleted_at",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        name: { bsonType: "string", minLength: 1 },
        plan_id: { bsonType: "objectId" },
        timezone: { bsonType: "string", minLength: 1 },
        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },
        settings: {
          bsonType: "object",
          required: [
            "slot_granularity_minutes",
            "cancellation_tolerance_hours",
            "payment_timeout_minutes",
            "advance_payment_percentage",
            "preferred_notification_channel"
          ],
          properties: {
            slot_granularity_minutes: {
              bsonType: "int",
              minimum: 5
            },
            cancellation_tolerance_hours: {
              bsonType: "int",
              minimum: 0
            },
            payment_timeout_minutes: {
              bsonType: "int",
              minimum: 1
            },
            advance_payment_percentage: {
              bsonType: "int",
              minimum: 0,
              maximum: 100
            },
            preferred_notification_channel: {
              bsonType: "string",
              enum: ["whatsapp", "email", "sms"]
            }
          }
        },
        booking_status: {
          bsonType: "string",
          enum: ["active", "suspended", "migration"]
        },
        ...auditFields,
        ...softDeleteField
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.tenants.createIndex(
  { tenant_id: 1 },
  {
    unique: true,
    name: "uq_tenants_tenant_id"
  }
);

db.tenants.createIndex(
  { deleted_at: 1 },
  {
    name: "idx_tenants_deleted_at"
  }
);

// ============================================================
// 3. services
// ============================================================

db.createCollection("services", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "name",
        "price",
        "duration_minutes",
        "active",
        "version",
        "created_by",
        "updated_by",
        "deleted_at",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        name: { bsonType: "string", minLength: 1 },
        description: { bsonType: "string" },
        price: moneySchema,
        duration_minutes: {
          bsonType: "int",
          minimum: 1
        },
        active: { bsonType: "bool" },
        ...auditFields,
        ...softDeleteField
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.services.createIndex(
  { tenant_id: 1, active: 1, deleted_at: 1 },
  {
    name: "idx_services_active_catalog"
  }
);

db.services.createIndex(
  { tenant_id: 1, name: 1 },
  {
    name: "idx_services_name"
  }
);

// ============================================================
// 4. professionals
// ============================================================

const workIntervalSchema = {
  bsonType: "object",
  required: ["start", "end"],
  properties: {
    start: {
      bsonType: "string",
      pattern: "^([^26_01][0-9]|2[0-3]):[0-5][0-9]$"
    },
    end: {
      bsonType: "string",
      pattern: "^([^26_01][0-9]|2[0-3]):[0-5][0-9]$"
    }
  }
};

db.createCollection("professionals", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "name",
        "services_ids",
        "schedule",
        "active",
        "keycloak_user_id",
        "version",
        "created_by",
        "updated_by",
        "deleted_at",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        name: { bsonType: "string", minLength: 1 },
        services_ids: {
          bsonType: "array",
          minItems: 1,
          items: { bsonType: "objectId" }
        },
        schedule: {
          bsonType: "object",
          properties: {
            monday: { bsonType: "array", items: workIntervalSchema },
            tuesday: { bsonType: "array", items: workIntervalSchema },
            wednesday: { bsonType: "array", items: workIntervalSchema },
            thursday: { bsonType: "array", items: workIntervalSchema },
            friday: { bsonType: "array", items: workIntervalSchema },
            saturday: { bsonType: "array", items: workIntervalSchema },
            sunday: { bsonType: "array", items: workIntervalSchema }
          }
        },
        active: { bsonType: "bool" },
        keycloak_user_id: { bsonType: "string", minLength: 1 },
        ...auditFields,
        ...softDeleteField
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.professionals.createIndex(
  { tenant_id: 1, active: 1, deleted_at: 1 },
  {
    name: "idx_professionals_active"
  }
);

db.professionals.createIndex(
  { tenant_id: 1, keycloak_user_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      deleted_at: null
    },
    name: "uq_professionals_keycloak_active"
  }
);

// ============================================================
// 5. appointments
// payment_reference es opcional: se crea después de iniciar
// la orden de pago. El historial completo vive en
// payment_transactions.
// ============================================================

db.createCollection("appointments", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "professional_id",
        "service_id",
        "service_snapshot",
        "commission_rate_snapshot",
        "plan_id_snapshot",
        "source",
        "client_info",
        "start_time",
        "end_time",
        "status",
        "payment_status",
        "needs_reassignment",
        "version",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        professional_id: { bsonType: "objectId" },
        service_id: { bsonType: "objectId" },
        service_snapshot: {
          bsonType: "object",
          required: ["name", "price", "duration_minutes"],
          properties: {
            name: { bsonType: "string", minLength: 1 },
            price: moneySchema,
            duration_minutes: {
              bsonType: "int",
              minimum: 1
            }
          }
        },
        commission_rate_snapshot: rateSchema,
        plan_id_snapshot: { bsonType: "objectId" },
        idempotency_key: { bsonType: "string", minLength: 1 },
        source: {
          bsonType: "string",
          enum: ["web", "whatsapp", "admin"]
        },
        payment_reference: {
          bsonType: "string",
          minLength: 1
        },
        latest_payment_transaction_id: {
          bsonType: "objectId"
        },
        client_info: {
          bsonType: "object",
          required: [
            "name",
            "habeas_data_accepted_at"
          ],
          properties: {
            client_id: { bsonType: "string" },
            name: { bsonType: "string", minLength: 1 },
            phone: { bsonType: "string" },
            email: { bsonType: "string" },
            habeas_data_accepted_at: { bsonType: "date" },
            ip: { bsonType: "string" },
            user_agent: { bsonType: "string" }
          }
        },
        start_time: { bsonType: "date" },
        end_time: { bsonType: "date" },
        status: {
          bsonType: "string",
          enum: [
            "pending_payment",
            "confirmed",
            "completed",
            "no_show",
            "cancelled",
            "expired",
            "needs_reassignment"
          ]
        },
        payment_status: {
          bsonType: "string",
          enum: [
            "pending",
            "approved",
            "rejected",
            "refunded",
            "partially_refunded"
          ]
        },
        cancellation: {
          bsonType: "object",
          required: [
            "requested_by",
            "requested_at",
            "policy_applied",
            "processing_fee",
            "refund_amount",
            "refund_status"
          ],
          properties: {
            requested_by: {
              bsonType: "string",
              enum: [
                "client",
                "owner",
                "professional",
                "system"
              ]
            },
            requested_at: { bsonType: "date" },
            reason: { bsonType: "string" },
            policy_applied: {
              bsonType: "string",
              enum: [
                "client_within_window",
                "client_outside_window",
                "tenant_cancelled",
                "no_show",
                "system_cancelled"
              ]
            },
            processing_fee: moneySchema,
            refund_amount: moneySchema,
            refund_status: {
              bsonType: "string",
              enum: [
                "not_applicable",
                "pending",
                "approved",
                "failed"
              ]
            },
            refund_reference: { bsonType: "string" },
            resolved_at: { bsonType: "date" }
          }
        },
        needs_reassignment: { bsonType: "bool" },
        ...auditFields
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.appointments.createIndex(
  { tenant_id: 1, idempotency_key: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotency_key: { $exists: true }
    },
    name: "uq_appointments_idempotency"
  }
);

db.appointments.createIndex(
  { tenant_id: 1, professional_id: 1, start_time: 1 },
  {
    name: "idx_appointments_professional_agenda"
  }
);

db.appointments.createIndex(
  { tenant_id: 1, payment_reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      payment_reference: { $exists: true }
    },
    name: "uq_appointments_payment_reference"
  }
);

db.appointments.createIndex(
  { tenant_id: 1, latest_payment_transaction_id: 1 },
  {
    sparse: true,
    name: "idx_appointments_latest_payment"
  }
);

db.appointments.createIndex(
  { tenant_id: 1, status: 1, payment_status: 1, created_at: 1 },
  {
    name: "idx_appointments_payment_expiry"
  }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.client_id": 1, start_time: -1 },
  {
    name: "idx_appointments_client_id_history"
  }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.phone": 1, start_time: -1 },
  {
    name: "idx_appointments_phone_history"
  }
);

db.appointments.createIndex(
  { tenant_id: 1, "client_info.email": 1, start_time: -1 },
  {
    name: "idx_appointments_email_history"
  }
);

// ============================================================
// 6. availability_blocks
// Documento principal para vacaciones, ausencias y bloqueos.
// Los slots derivados se insertan en time_slots.
// ============================================================

db.createCollection("availability_blocks", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "professional_id",
        "start_time",
        "end_time",
        "status",
        "version",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        professional_id: { bsonType: "objectId" },
        start_time: { bsonType: "date" },
        end_time: { bsonType: "date" },
        reason: { bsonType: "string" },
        status: {
          bsonType: "string",
          enum: ["active", "cancelled"]
        },
        ...auditFields
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.availability_blocks.createIndex(
  { tenant_id: 1, professional_id: 1, start_time: 1 },
  {
    name: "idx_availability_blocks_professional"
  }
);

// ============================================================
// 7. time_slots
//
// Regla de aplicación:
// occupation_type="appointment": appointment_id presente y block_id ausente.
// occupation_type="block": block_id presente y appointment_id ausente.
// El documento principal y sus slots se crean/eliminan en la
// misma transacción MongoDB.
// ============================================================

db.createCollection("time_slots", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "professional_id",
        "slot_start",
        "occupation_type",
        "created_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        professional_id: { bsonType: "objectId" },
        slot_start: { bsonType: "date" },
        occupation_type: {
          bsonType: "string",
          enum: ["appointment", "block"]
        },
        appointment_id: { bsonType: "objectId" },
        block_id: { bsonType: "objectId" },
        created_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.time_slots.createIndex(
  { tenant_id: 1, professional_id: 1, slot_start: 1 },
  {
    unique: true,
    name: "uq_time_slots_professional_start"
  }
);

db.time_slots.createIndex(
  { appointment_id: 1 },
  {
    sparse: true,
    name: "idx_time_slots_appointment"
  }
);

db.time_slots.createIndex(
  { block_id: 1 },
  {
    sparse: true,
    name: "idx_time_slots_block"
  }
);

// ============================================================
// 8. payment_transactions
//
// Historial técnico de operaciones con pasarelas:
// charge, refund, chargeback y payout.
//
// provider no usa enum cerrado para permitir nuevos adaptadores.
// La Lambda valida que el proveedor existe, está activo y tiene
// adaptador implementado.
// ============================================================

db.createCollection("payment_transactions", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "appointment_id",
        "provider",
        "operation",
        "internal_reference",
        "amount",
        "currency",
        "status",
        "version",
        "created_by",
        "updated_by",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        appointment_id: { bsonType: "objectId" },
        provider: providerSchema,
        provider_transaction_id: { bsonType: "string" },
        provider_event_id: { bsonType: "string" },
        internal_reference: { bsonType: "string", minLength: 1 },
        operation: {
          bsonType: "string",
          enum: ["charge", "refund", "chargeback", "payout"]
        },
        amount: moneySchema,
        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },
        status: {
          bsonType: "string",
          enum: [
            "pending",
            "approved",
            "declined",
            "failed",
            "refunded",
            "partially_refunded"
          ]
        },
        metadata: { bsonType: "object" },
        ...auditFields
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.payment_transactions.createIndex(
  { tenant_id: 1, internal_reference: 1 },
  {
    unique: true,
    name: "uq_payment_transactions_internal_reference"
  }
);

db.payment_transactions.createIndex(
  { provider: 1, provider_transaction_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provider_transaction_id: { $exists: true }
    },
    name: "uq_payment_transactions_provider_transaction"
  }
);

db.payment_transactions.createIndex(
  { provider: 1, provider_event_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provider_event_id: { $exists: true }
    },
    name: "uq_payment_transactions_provider_event"
  }
);

db.payment_transactions.createIndex(
  { tenant_id: 1, appointment_id: 1, created_at: -1 },
  {
    name: "idx_payment_transactions_appointment"
  }
);

// ============================================================
// 9. ledger
//
// Append-only. Los permisos de Atlas deben impedir update/delete.
// payment_rejected es un evento neutro: amount=0,
// account="payment_event", direction="neutral".
// ============================================================

db.createCollection("ledger", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "transaction_id",
        "type",
        "account",
        "direction",
        "amount",
        "currency",
        "status",
        "timestamp"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        transaction_id: { bsonType: "string", minLength: 1 },
        appointment_id: { bsonType: "objectId" },
        payout_id: { bsonType: "objectId" },
        payment_transaction_id: { bsonType: "objectId" },
        payment_reference: { bsonType: "string" },
        type: {
          bsonType: "string",
          enum: [
            "payment_approved",
            "payment_rejected",
            "platform_commission",
            "tenant_credit",
            "refund",
            "processing_fee",
            "payout_weekly",
            "balance_adjustment"
          ]
        },
        account: {
          bsonType: "string",
          enum: [
            "tenant_balance",
            "platform_revenue",
            "customer_refund_liability",
            "payout_liability",
            "payment_event"
          ]
        },
        direction: {
          bsonType: "string",
          enum: ["credit", "debit", "neutral"]
        },
        amount: moneySchema,
        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },
        commission_rate_snapshot: rateSchema,
        status: {
          bsonType: "string",
          enum: ["pending", "posted", "reversed", "failed"]
        },
        idempotency_key: { bsonType: "string" },
        source: { bsonType: "string" },
        source_event_id: { bsonType: "string" },
        metadata: { bsonType: "object" },
        timestamp: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.ledger.createIndex(
  { transaction_id: 1 },
  {
    unique: true,
    name: "uq_ledger_transaction_id"
  }
);

db.ledger.createIndex(
  { tenant_id: 1, timestamp: 1 },
  {
    name: "idx_ledger_tenant_timestamp"
  }
);

db.ledger.createIndex(
  { tenant_id: 1, appointment_id: 1, timestamp: 1 },
  {
    name: "idx_ledger_appointment"
  }
);

db.ledger.createIndex(
  { tenant_id: 1, payout_id: 1, timestamp: 1 },
  {
    sparse: true,
    name: "idx_ledger_payout"
  }
);

db.ledger.createIndex(
  { tenant_id: 1, payment_transaction_id: 1, timestamp: 1 },
  {
    sparse: true,
    name: "idx_ledger_payment_transaction"
  }
);

db.ledger.createIndex(
  { tenant_id: 1, idempotency_key: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotency_key: { $exists: true }
    },
    name: "uq_ledger_idempotency"
  }
);

// ============================================================
// 10. whatsapp_conversations
// ============================================================

db.createCollection("whatsapp_conversations", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "conversation_id",
        "tenant_id",
        "phone",
        "whatsapp_message_id",
        "status",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        conversation_id: { bsonType: "string", minLength: 1 },
        tenant_id: { bsonType: "string", minLength: 1 },
        phone: { bsonType: "string", minLength: 1 },
        whatsapp_message_id: { bsonType: "string", minLength: 1 },
        intent: { bsonType: "string" },
        payload: { bsonType: "object" },
        appointment_id: { bsonType: "objectId" },
        status: {
          bsonType: "string",
          enum: [
            "received",
            "processing",
            "waiting_customer",
            "payment_pending",
            "completed",
            "failed",
            "redirected_to_web"
          ]
        },
        created_at: { bsonType: "date" },
        updated_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.whatsapp_conversations.createIndex(
  { conversation_id: 1 },
  {
    unique: true,
    name: "uq_whatsapp_conversations_conversation"
  }
);

db.whatsapp_conversations.createIndex(
  { whatsapp_message_id: 1 },
  {
    unique: true,
    name: "uq_whatsapp_conversations_message"
  }
);

db.whatsapp_conversations.createIndex(
  { tenant_id: 1, phone: 1, created_at: -1 },
  {
    name: "idx_whatsapp_conversations_client"
  }
);

// ============================================================
// 11. notifications
//
// Los reintentos actualizan el mismo documento, incrementando attempts.
// Si necesitas persistir cada intento individual, crea una colección
// notification_attempts en una evolución posterior.
// ============================================================

db.createCollection("notifications", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "appointment_id",
        "channel",
        "type",
        "status",
        "attempts",
        "archived",
        "created_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: { bsonType: "string", minLength: 1 },
        appointment_id: { bsonType: "objectId" },
        channel: {
          bsonType: "string",
          enum: ["whatsapp", "email", "sms"]
        },
        type: {
          bsonType: "string",
          enum: ["confirmation", "reminder", "cancellation"]
        },
        status: {
          bsonType: "string",
          enum: ["pending", "sent", "failed", "fallback_sent"]
        },
        provider_message_id: { bsonType: "string" },
        attempts: {
          bsonType: "int",
          minimum: 0
        },
        last_error: { bsonType: "string" },
        ...archiveFields,
        created_at: { bsonType: "date" },
        sent_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.notifications.createIndex(
  { tenant_id: 1, appointment_id: 1, type: 1, channel: 1 },
  {
    unique: true,
    name: "uq_notifications_appointment_type_channel"
  }
);

db.notifications.createIndex(
  { status: 1, created_at: 1 },
  {
    name: "idx_notifications_delivery_queue"
  }
);

db.notifications.createIndex(
  { archived: 1, created_at: 1 },
  {
    name: "idx_notifications_archival"
  }
);

// ============================================================
// 12. audit_logs
//
// tenant_id es opcional: las operaciones de plans y platform_users
// son globales y no pertenecen a un tenant.
// event_id debe ser estable y derivado del evento Change Stream.
// ============================================================

db.createCollection("audit_logs", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "event_id",
        "collection",
        "document_id",
        "operation",
        "actor",
        "archived",
        "timestamp"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        event_id: { bsonType: "string", minLength: 1 },
        tenant_id: {
          bsonType: ["string", "null"]
        },
        collection: { bsonType: "string", minLength: 1 },
        document_id: { bsonType: "objectId" },
        operation: {
          bsonType: "string",
          enum: ["insert", "update", "replace", "delete"]
        },
        actor: { bsonType: "string", minLength: 1 },
        before: {
          bsonType: ["object", "null"]
        },
        after: {
          bsonType: ["object", "null"]
        },
        resume_token: { bsonType: "object" },
        ...archiveFields,
        timestamp: { bsonType: "date" }
      }
    }
  },
  validationLevel: "moderate",
  validationAction: "error"
});

db.audit_logs.createIndex(
  { event_id: 1 },
  {
    unique: true,
    name: "uq_audit_logs_event"
  }
);

db.audit_logs.createIndex(
  { tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 },
  {
    name: "idx_audit_logs_document_history"
  }
);

db.audit_logs.createIndex(
  { actor: 1, timestamp: -1 },
  {
    name: "idx_audit_logs_actor_history"
  }
);

db.audit_logs.createIndex(
  { archived: 1, timestamp: 1 },
  {
    name: "idx_audit_logs_archival"
  }
);

// ============================================================
// 13. platform_users
// Administradores globales. No pertenecen a un tenant.
// ============================================================

db.createCollection("platform_users", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "keycloak_user_id",
        "role",
        "status",
        "synced_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        keycloak_user_id: {
          bsonType: "string",
          minLength: 1
        },
        role: {
          bsonType: "string",
          enum: ["admin"]
        },
        status: {
          bsonType: "string",
          enum: ["active", "revoked"]
        },
        synced_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.platform_users.createIndex(
  { keycloak_user_id: 1 },
  {
    unique: true,
    name: "uq_platform_users_keycloak"
  }
);

// ============================================================
// 14. tenant_users
//
// Un usuario puede tener distintos roles en el mismo tenant.
// Por ejemplo, owner y professional.
// ============================================================

db.createCollection("tenant_users", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "keycloak_user_id",
        "role",
        "status",
        "synced_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: {
          bsonType: "string",
          minLength: 1
        },
        keycloak_user_id: {
          bsonType: "string",
          minLength: 1
        },
        role: {
          bsonType: "string",
          enum: ["owner", "professional", "client"]
        },
        status: {
          bsonType: "string",
          enum: ["active", "revoked"]
        },
        synced_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.tenant_users.createIndex(
  { tenant_id: 1, keycloak_user_id: 1, role: 1 },
  {
    unique: true,
    name: "uq_tenant_users_membership_role"
  }
);

// ============================================================
// 15. payout_accounts
// Las cuentas se almacenan tokenizadas, no como números bancarios.
// ============================================================

db.createCollection("payout_accounts", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "provider",
        "account_type",
        "account_token",
        "account_last4",
        "currency",
        "verification_status",
        "is_default",
        "version",
        "created_by",
        "updated_by",
        "deleted_at",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: {
          bsonType: "string",
          minLength: 1
        },
        provider: providerSchema,
        account_type: {
          bsonType: "string",
          enum: ["bank_account", "digital_wallet"]
        },
        account_token: {
          bsonType: "string",
          minLength: 1
        },
        account_last4: {
          bsonType: "string",
          pattern: "^[0-9]{4}$"
        },
        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },
        verification_status: {
          bsonType: "string",
          enum: ["pending", "verified", "rejected"]
        },
        is_default: { bsonType: "bool" },
        ...auditFields,
        ...softDeleteField
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.payout_accounts.createIndex(
  { tenant_id: 1, is_default: 1 },
  {
    unique: true,
    partialFilterExpression: {
      is_default: true,
      deleted_at: null
    },
    name: "uq_payout_accounts_default"
  }
);

db.payout_accounts.createIndex(
  { tenant_id: 1, provider: 1, account_token: 1 },
  {
    unique: true,
    name: "uq_payout_accounts_token"
  }
);

// ============================================================
// 16. payouts
//
// Formula de dominio que debe validar la Lambda:
// net_amount = gross_amount - commission_amount - refund_amount - debt_amount
// Los valores se guardan no negativos; el resultado neto debe ser >= 0.
// ============================================================

db.createCollection("payouts", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "tenant_id",
        "payout_account_id",
        "provider",
        "period_start",
        "period_end",
        "gross_amount",
        "commission_amount",
        "refund_amount",
        "debt_amount",
        "net_amount",
        "currency",
        "status",
        "version",
        "created_by",
        "updated_by",
        "requested_at",
        "created_at",
        "updated_at"
      ],
      properties: {
        _id: { bsonType: "objectId" },
        tenant_id: {
          bsonType: "string",
          minLength: 1
        },
        payout_account_id: { bsonType: "objectId" },
        provider: providerSchema,
        period_start: { bsonType: "date" },
        period_end: { bsonType: "date" },
        gross_amount: moneySchema,
        commission_amount: moneySchema,
        refund_amount: moneySchema,
        debt_amount: moneySchema,
        net_amount: moneySchema,
        currency: {
          bsonType: "string",
          enum: ["COP", "USD"]
        },
        status: {
          bsonType: "string",
          enum: [
            "pending",
            "processing",
            "completed",
            "failed",
            "cancelled"
          ]
        },
        provider_reference: { bsonType: "string" },
        requested_at: { bsonType: "date" },
        completed_at: { bsonType: "date" },
        ...auditFields
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

db.payouts.createIndex(
  { tenant_id: 1, period_start: 1, period_end: 1 },
  {
    unique: true,
    name: "uq_payouts_tenant_period"
  }
);

db.payouts.createIndex(
  { tenant_id: 1, status: 1, created_at: -1 },
  {
    name: "idx_payouts_status"
  }
);

db.payouts.createIndex(
  { provider: 1, provider_reference: 1 },
  {
    unique: true,
    partialFilterExpression: {
      provider_reference: { $exists: true }
    },
    name: "uq_payouts_provider_reference"
  }
);

// ============================================================
// Pre/post-imágenes para colecciones mutables que se auditan.
// Change Streams puede usar pre/post imágenes cuando están habilitadas.
// ============================================================

[
  "plans",
  "tenants",
  "services",
  "professionals",
  "appointments",
  "availability_blocks",
  "payment_transactions",
  "payout_accounts",
  "payouts"
].forEach((collectionName) => {
  db.runCommand({
    collMod: collectionName,
    changeStreamPreAndPostImages: {
      enabled: true
    }
  });
});

print("✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.");
```


## Cambios aplicados

### `payment_reference` pasó a ser opcional

La cita puede crearse en `pending_payment` antes de tener una referencia final de pasarela. Por eso se mantiene el campo e índice único parcial, pero se elimina su obligatoriedad. El detalle de cada intento se conserva en `payment_transactions`.

### Historial del cliente restaurado

Se agregaron índices por `client_id`, teléfono y correo. Esto permite cubrir historial de citas de clientes autenticados y de invitados, requisito funcional del portal del cliente.[^26_4]

### Liquidaciones con proveedor explícito

`payouts` ahora exige `provider` y `requested_at`. La referencia del proveedor se indexa junto con `provider`, evitando colisiones si dos integradores distintos usan referencias similares.

### Notificaciones sin duplicados

El índice de `notifications` pasó a ser único por:

```text
tenant_id + appointment_id + type + channel
```

Así una Lambda reintentada no crea dos notificaciones lógicas de confirmación por WhatsApp para la misma cita. Los reintentos actualizan el mismo documento e incrementan `attempts`.

### Auditoría global y por tenant

`audit_logs.tenant_id` dejó de ser obligatorio porque los cambios sobre `plans` y `platform_users` son globales. Cuando aplique, se guarda un string de tenant; cuando sea global, se guarda `null` o se omite.

### Archivo antes de purga

Se conservan campos de archivo en `notifications` y `audit_logs`, pero la eliminación debe hacerla una Lambda después de exportar a R2 y verificar el resultado. Un TTL no realiza archivado automático; solo elimina documentos al cumplirse su vencimiento.[^26_3][^26_1]

### Reglas que siguen en Lambdas

MongoDB no puede garantizar por este script:

- Que exista teléfono o correo en `client_info`.
- Que `start_time < end_time`.
- Que los intervalos de horario no se crucen.
- Que las duraciones sean múltiplos del grid.
- Que un servicio y profesional pertenezcan al mismo tenant.
- Que un tenant no cambie de moneda o granularidad en condiciones indebidas.
- Que una cuenta `pending` no sea marcada como predeterminada.
- Que `net_amount` sea igual al cálculo financiero.
- Que `occupation_type` coincida exactamente con `appointment_id` o `block_id`.
- Que las actualizaciones usen OCC.

Estas validaciones deben aplicarse en las Lambdas y, para cambios relacionados, dentro de transacciones de MongoDB.

<span style="display:none">[^26_5]</span>

<div align="center">⁂</div>

[^26_1]: https://www.mongodb.com/docs/manual/core/index-ttl/

[^26_2]: https://www.mongodb.com/docs/v8.0/core/index-partial/

[^26_3]: https://www.mongodb.com/es/docs/v8.0/core/index-ttl/

[^26_4]: Grupo-3.-Documento_Requisitos_SRS_ReservaYa-2.pdf

[^26_5]: https://docs.aws.amazon.com/en_us/eventbridge/latest/userguide/eb-scheduled-rule-pattern.html


---

# Ayúdame a generar el documento de modelo de datos para el script:

/\*\*

- ReservaYa — Script de creación de base de datos en MongoDB Atlas
- 
- Ejecutar con mongosh:

```
- mongosh "mongodb+srv://\<user>:\<pass>@\<cluster>.mongodb.net/reservaya" \\
```

- --file setup-reservaya-atlas.js
- 
- Diseño:
-     - Crea 16 colecciones.
-     - MongoDB no aplica claves foráneas: las Lambdas deben validar tenant_id,
- relaciones entre documentos y reglas de negocio.
-     - OCC se implementa en Lambdas mediante filtros { \_id, version } y
- \$inc: { version: 1 }. Declarar version aquí no implementa OCC por sí solo.
-     - ledger es append-only: los permisos insert/find sin update/delete deben
- configurarse en Atlas Database Access.
-     - audit_logs se alimenta desde Change Streams / Atlas Triggers y requiere
- un listener idempotente que use event_id estable.
-     - Los documentos archivados se exportan a Cloudflare R2 desde EventBridge
-     - Lambda y luego se purgan mediante una Lambda controlada. No se usa TTL
- parcial en colecciones normales.
- 
- Este script es de creación inicial. Si las colecciones ya existen,
- db.createCollection() fallará. Para migraciones posteriores usar collMod,
- createIndex y scripts de migración versionados.
\*/

use("reservaya");

// ============================================================
// Helpers reutilizables para validadores
// ============================================================

const auditFields = {
version: { bsonType: "int", minimum: 1 },
created_by: { bsonType: "string", minLength: 1 },
updated_by: { bsonType: "string", minLength: 1 },
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
};

const softDeleteField = {
deleted_at: { bsonType: ["date", "null"] }
};

const archiveFields = {
archived: { bsonType: "bool" },
archived_at: { bsonType: ["date", "null"] },
archive_object_key: { bsonType: ["string", "null"] }
};

const providerSchema = {
bsonType: "string",
minLength: 2,
maxLength: 64,
pattern: "^[a-z0-9][a-z0-9\_-]\*\$"
};

const moneySchema = {
bsonType: "decimal",
minimum: Decimal128("0")
};

const rateSchema = {
bsonType: "decimal",
minimum: Decimal128("0"),
maximum: Decimal128("1")
};

// ============================================================
// 1. plans
// Colección global. No lleva tenant_id porque un plan puede servir
// a múltiples tenants.
// ============================================================

db.createCollection("plans", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"name",
"commission_rate",
"active",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
name: { bsonType: "string", minLength: 1 },
commission_rate: rateSchema,
fixed_fee: moneySchema,
active: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.plans.createIndex(
{ name: 1 },
{
unique: true,
name: "uq_plans_name"
}
);

// ============================================================
// 2. tenants
// ============================================================

db.createCollection("tenants", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"plan_id",
"timezone",
"currency",
"settings",
"booking_status",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
plan_id: { bsonType: "objectId" },
timezone: { bsonType: "string", minLength: 1 },
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
settings: {
bsonType: "object",

required: $$
"slot_granularity_minutes",
"cancellation_tolerance_hours",
"payment_timeout_minutes",
"advance_payment_percentage",
"preferred_notification_channel"
$$,

properties: {
slot_granularity_minutes: {
bsonType: "int",
minimum: 5
},
cancellation_tolerance_hours: {
bsonType: "int",
minimum: 0
},
payment_timeout_minutes: {
bsonType: "int",
minimum: 1
},
advance_payment_percentage: {
bsonType: "int",
minimum: 0,
maximum: 100
},
preferred_notification_channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
}
}
},
booking_status: {
bsonType: "string",
enum: ["active", "suspended", "migration"]
},
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenants.createIndex(
{ tenant_id: 1 },
{
unique: true,
name: "uq_tenants_tenant_id"
}
);

db.tenants.createIndex(
{ deleted_at: 1 },
{
name: "idx_tenants_deleted_at"
}
);

// ============================================================
// 3. services
// ============================================================

db.createCollection("services", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"price",
"duration_minutes",
"active",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
description: { bsonType: "string" },
price: moneySchema,
duration_minutes: {
bsonType: "int",
minimum: 1
},
active: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.services.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{
name: "idx_services_active_catalog"
}
);

db.services.createIndex(
{ tenant_id: 1, name: 1 },
{
name: "idx_services_name"
}
);

// ============================================================
// 4. professionals
// ============================================================

const workIntervalSchema = {
bsonType: "object",
required: ["start", "end"],
properties: {
start: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
},
end: {
bsonType: "string",
pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$"
}
}
};

db.createCollection("professionals", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"name",
"services_ids",
"schedule",
"active",
"keycloak_user_id",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
name: { bsonType: "string", minLength: 1 },
services_ids: {
bsonType: "array",
minItems: 1,
items: { bsonType: "objectId" }
},
schedule: {
bsonType: "object",
properties: {
monday: { bsonType: "array", items: workIntervalSchema },
tuesday: { bsonType: "array", items: workIntervalSchema },
wednesday: { bsonType: "array", items: workIntervalSchema },
thursday: { bsonType: "array", items: workIntervalSchema },
friday: { bsonType: "array", items: workIntervalSchema },
saturday: { bsonType: "array", items: workIntervalSchema },
sunday: { bsonType: "array", items: workIntervalSchema }
}
},
active: { bsonType: "bool" },
keycloak_user_id: { bsonType: "string", minLength: 1 },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.professionals.createIndex(
{ tenant_id: 1, active: 1, deleted_at: 1 },
{
name: "idx_professionals_active"
}
);

db.professionals.createIndex(
{ tenant_id: 1, keycloak_user_id: 1 },
{
unique: true,
partialFilterExpression: {
deleted_at: null
},
name: "uq_professionals_keycloak_active"
}
);

// ============================================================
// 5. appointments
// payment_reference es opcional: se crea después de iniciar
// la orden de pago. El historial completo vive en
// payment_transactions.
// ============================================================

db.createCollection("appointments", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"service_id",
"service_snapshot",
"commission_rate_snapshot",
"plan_id_snapshot",
"source",
"client_info",
"start_time",
"end_time",
"status",
"payment_status",
"needs_reassignment",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
service_id: { bsonType: "objectId" },
service_snapshot: {
bsonType: "object",
required: ["name", "price", "duration_minutes"],
properties: {
name: { bsonType: "string", minLength: 1 },
price: moneySchema,
duration_minutes: {
bsonType: "int",
minimum: 1
}
}
},
commission_rate_snapshot: rateSchema,
plan_id_snapshot: { bsonType: "objectId" },
idempotency_key: { bsonType: "string", minLength: 1 },
source: {
bsonType: "string",
enum: ["web", "whatsapp", "admin"]
},
payment_reference: {
bsonType: "string",
minLength: 1
},
latest_payment_transaction_id: {
bsonType: "objectId"
},
client_info: {
bsonType: "object",

required: $$
"name",
"habeas_data_accepted_at"
$$,

properties: {
client_id: { bsonType: "string" },
name: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string" },
email: { bsonType: "string" },
habeas_data_accepted_at: { bsonType: "date" },
ip: { bsonType: "string" },
user_agent: { bsonType: "string" }
}
},
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
status: {
bsonType: "string",

enum: $$
"pending_payment",
"confirmed",
"completed",
"no_show",
"cancelled",
"expired",
"needs_reassignment"
$$

},
payment_status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"rejected",
"refunded",
"partially_refunded"
$$

},
cancellation: {
bsonType: "object",

required: $$
"requested_by",
"requested_at",
"policy_applied",
"processing_fee",
"refund_amount",
"refund_status"
$$,

properties: {
requested_by: {
bsonType: "string",

enum: $$
"client",
"owner",
"professional",
"system"
$$

},
requested_at: { bsonType: "date" },
reason: { bsonType: "string" },
policy_applied: {
bsonType: "string",

enum: $$
"client_within_window",
"client_outside_window",
"tenant_cancelled",
"no_show",
"system_cancelled"
$$

},
processing_fee: moneySchema,
refund_amount: moneySchema,
refund_status: {
bsonType: "string",

enum: $$
"not_applicable",
"pending",
"approved",
"failed"
$$

},
refund_reference: { bsonType: "string" },
resolved_at: { bsonType: "date" }
}
},
needs_reassignment: { bsonType: "bool" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.appointments.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_appointments_idempotency"
}
);

db.appointments.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{
name: "idx_appointments_professional_agenda"
}
);

db.appointments.createIndex(
{ tenant_id: 1, payment_reference: 1 },
{
unique: true,
partialFilterExpression: {
payment_reference: { \$exists: true }
},
name: "uq_appointments_payment_reference"
}
);

db.appointments.createIndex(
{ tenant_id: 1, latest_payment_transaction_id: 1 },
{
sparse: true,
name: "idx_appointments_latest_payment"
}
);

db.appointments.createIndex(
{ tenant_id: 1, status: 1, payment_status: 1, created_at: 1 },
{
name: "idx_appointments_payment_expiry"
}
);

db.appointments.createIndex(
{ tenant_id: 1, "client_info.client_id": 1, start_time: -1 },
{
name: "idx_appointments_client_id_history"
}
);

db.appointments.createIndex(
{ tenant_id: 1, "client_info.phone": 1, start_time: -1 },
{
name: "idx_appointments_phone_history"
}
);

db.appointments.createIndex(
{ tenant_id: 1, "client_info.email": 1, start_time: -1 },
{
name: "idx_appointments_email_history"
}
);

// ============================================================
// 6. availability_blocks
// Documento principal para vacaciones, ausencias y bloqueos.
// Los slots derivados se insertan en time_slots.
// ============================================================

db.createCollection("availability_blocks", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"start_time",
"end_time",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
start_time: { bsonType: "date" },
end_time: { bsonType: "date" },
reason: { bsonType: "string" },
status: {
bsonType: "string",
enum: ["active", "cancelled"]
},
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.availability_blocks.createIndex(
{ tenant_id: 1, professional_id: 1, start_time: 1 },
{
name: "idx_availability_blocks_professional"
}
);

// ============================================================
// 7. time_slots
//
// Regla de aplicación:
// occupation_type="appointment": appointment_id presente y block_id ausente.
// occupation_type="block": block_id presente y appointment_id ausente.
// El documento principal y sus slots se crean/eliminan en la
// misma transacción MongoDB.
// ============================================================

db.createCollection("time_slots", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"professional_id",
"slot_start",
"occupation_type",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
professional_id: { bsonType: "objectId" },
slot_start: { bsonType: "date" },
occupation_type: {
bsonType: "string",
enum: ["appointment", "block"]
},
appointment_id: { bsonType: "objectId" },
block_id: { bsonType: "objectId" },
created_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.time_slots.createIndex(
{ tenant_id: 1, professional_id: 1, slot_start: 1 },
{
unique: true,
name: "uq_time_slots_professional_start"
}
);

db.time_slots.createIndex(
{ appointment_id: 1 },
{
sparse: true,
name: "idx_time_slots_appointment"
}
);

db.time_slots.createIndex(
{ block_id: 1 },
{
sparse: true,
name: "idx_time_slots_block"
}
);

// ============================================================
// 8. payment_transactions
//
// Historial técnico de operaciones con pasarelas:
// charge, refund, chargeback y payout.
//
// provider no usa enum cerrado para permitir nuevos adaptadores.
// La Lambda valida que el proveedor existe, está activo y tiene
// adaptador implementado.
// ============================================================

db.createCollection("payment_transactions", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"appointment_id",
"provider",
"operation",
"internal_reference",
"amount",
"currency",
"status",
"version",
"created_by",
"updated_by",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
provider: providerSchema,
provider_transaction_id: { bsonType: "string" },
provider_event_id: { bsonType: "string" },
internal_reference: { bsonType: "string", minLength: 1 },
operation: {
bsonType: "string",
enum: ["charge", "refund", "chargeback", "payout"]
},
amount: moneySchema,
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"approved",
"declined",
"failed",
"refunded",
"partially_refunded"
$$

},
metadata: { bsonType: "object" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payment_transactions.createIndex(
{ tenant_id: 1, internal_reference: 1 },
{
unique: true,
name: "uq_payment_transactions_internal_reference"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_transaction_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_transaction_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_transaction"
}
);

db.payment_transactions.createIndex(
{ provider: 1, provider_event_id: 1 },
{
unique: true,
partialFilterExpression: {
provider_event_id: { \$exists: true }
},
name: "uq_payment_transactions_provider_event"
}
);

db.payment_transactions.createIndex(
{ tenant_id: 1, appointment_id: 1, created_at: -1 },
{
name: "idx_payment_transactions_appointment"
}
);

// ============================================================
// 9. ledger
//
// Append-only. Los permisos de Atlas deben impedir update/delete.
// payment_rejected es un evento neutro: amount=0,
// account="payment_event", direction="neutral".
// ============================================================

db.createCollection("ledger", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"transaction_id",
"type",
"account",
"direction",
"amount",
"currency",
"status",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
transaction_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
payout_id: { bsonType: "objectId" },
payment_transaction_id: { bsonType: "objectId" },
payment_reference: { bsonType: "string" },
type: {
bsonType: "string",

enum: $$
"payment_approved",
"payment_rejected",
"platform_commission",
"tenant_credit",
"refund",
"processing_fee",
"payout_weekly",
"balance_adjustment"
$$

},
account: {
bsonType: "string",

enum: $$
"tenant_balance",
"platform_revenue",
"customer_refund_liability",
"payout_liability",
"payment_event"
$$

},
direction: {
bsonType: "string",
enum: ["credit", "debit", "neutral"]
},
amount: moneySchema,
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
commission_rate_snapshot: rateSchema,
status: {
bsonType: "string",
enum: ["pending", "posted", "reversed", "failed"]
},
idempotency_key: { bsonType: "string" },
source: { bsonType: "string" },
source_event_id: { bsonType: "string" },
metadata: { bsonType: "object" },
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.ledger.createIndex(
{ transaction_id: 1 },
{
unique: true,
name: "uq_ledger_transaction_id"
}
);

db.ledger.createIndex(
{ tenant_id: 1, timestamp: 1 },
{
name: "idx_ledger_tenant_timestamp"
}
);

db.ledger.createIndex(
{ tenant_id: 1, appointment_id: 1, timestamp: 1 },
{
name: "idx_ledger_appointment"
}
);

db.ledger.createIndex(
{ tenant_id: 1, payout_id: 1, timestamp: 1 },
{
sparse: true,
name: "idx_ledger_payout"
}
);

db.ledger.createIndex(
{ tenant_id: 1, payment_transaction_id: 1, timestamp: 1 },
{
sparse: true,
name: "idx_ledger_payment_transaction"
}
);

db.ledger.createIndex(
{ tenant_id: 1, idempotency_key: 1 },
{
unique: true,
partialFilterExpression: {
idempotency_key: { \$exists: true }
},
name: "uq_ledger_idempotency"
}
);

// ============================================================
// 10. whatsapp_conversations
// ============================================================

db.createCollection("whatsapp_conversations", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"conversation_id",
"tenant_id",
"phone",
"whatsapp_message_id",
"status",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
conversation_id: { bsonType: "string", minLength: 1 },
tenant_id: { bsonType: "string", minLength: 1 },
phone: { bsonType: "string", minLength: 1 },
whatsapp_message_id: { bsonType: "string", minLength: 1 },
intent: { bsonType: "string" },
payload: { bsonType: "object" },
appointment_id: { bsonType: "objectId" },
status: {
bsonType: "string",

enum: $$
"received",
"processing",
"waiting_customer",
"payment_pending",
"completed",
"failed",
"redirected_to_web"
$$

},
created_at: { bsonType: "date" },
updated_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.whatsapp_conversations.createIndex(
{ conversation_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_conversation"
}
);

db.whatsapp_conversations.createIndex(
{ whatsapp_message_id: 1 },
{
unique: true,
name: "uq_whatsapp_conversations_message"
}
);

db.whatsapp_conversations.createIndex(
{ tenant_id: 1, phone: 1, created_at: -1 },
{
name: "idx_whatsapp_conversations_client"
}
);

// ============================================================
// 11. notifications
//
// Los reintentos actualizan el mismo documento, incrementando attempts.
// Si necesitas persistir cada intento individual, crea una colección
// notification_attempts en una evolución posterior.
// ============================================================

db.createCollection("notifications", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"appointment_id",
"channel",
"type",
"status",
"attempts",
"archived",
"created_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: { bsonType: "string", minLength: 1 },
appointment_id: { bsonType: "objectId" },
channel: {
bsonType: "string",
enum: ["whatsapp", "email", "sms"]
},
type: {
bsonType: "string",
enum: ["confirmation", "reminder", "cancellation"]
},
status: {
bsonType: "string",
enum: ["pending", "sent", "failed", "fallback_sent"]
},
provider_message_id: { bsonType: "string" },
attempts: {
bsonType: "int",
minimum: 0
},
last_error: { bsonType: "string" },
...archiveFields,
created_at: { bsonType: "date" },
sent_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.notifications.createIndex(
{ tenant_id: 1, appointment_id: 1, type: 1, channel: 1 },
{
unique: true,
name: "uq_notifications_appointment_type_channel"
}
);

db.notifications.createIndex(
{ status: 1, created_at: 1 },
{
name: "idx_notifications_delivery_queue"
}
);

db.notifications.createIndex(
{ archived: 1, created_at: 1 },
{
name: "idx_notifications_archival"
}
);

// ============================================================
// 12. audit_logs
//
// tenant_id es opcional: las operaciones de plans y platform_users
// son globales y no pertenecen a un tenant.
// event_id debe ser estable y derivado del evento Change Stream.
// ============================================================

db.createCollection("audit_logs", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"event_id",
"collection",
"document_id",
"operation",
"actor",
"archived",
"timestamp"
$$,

properties: {
\_id: { bsonType: "objectId" },
event_id: { bsonType: "string", minLength: 1 },
tenant_id: {
bsonType: ["string", "null"]
},
collection: { bsonType: "string", minLength: 1 },
document_id: { bsonType: "objectId" },
operation: {
bsonType: "string",
enum: ["insert", "update", "replace", "delete"]
},
actor: { bsonType: "string", minLength: 1 },
before: {
bsonType: ["object", "null"]
},
after: {
bsonType: ["object", "null"]
},
resume_token: { bsonType: "object" },
...archiveFields,
timestamp: { bsonType: "date" }
}
}
},
validationLevel: "moderate",
validationAction: "error"
});

db.audit_logs.createIndex(
{ event_id: 1 },
{
unique: true,
name: "uq_audit_logs_event"
}
);

db.audit_logs.createIndex(
{ tenant_id: 1, collection: 1, document_id: 1, timestamp: -1 },
{
name: "idx_audit_logs_document_history"
}
);

db.audit_logs.createIndex(
{ actor: 1, timestamp: -1 },
{
name: "idx_audit_logs_actor_history"
}
);

db.audit_logs.createIndex(
{ archived: 1, timestamp: 1 },
{
name: "idx_audit_logs_archival"
}
);

// ============================================================
// 13. platform_users
// Administradores globales. No pertenecen a un tenant.
// ============================================================

db.createCollection("platform_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
keycloak_user_id: {
bsonType: "string",
minLength: 1
},
role: {
bsonType: "string",
enum: ["admin"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.platform_users.createIndex(
{ keycloak_user_id: 1 },
{
unique: true,
name: "uq_platform_users_keycloak"
}
);

// ============================================================
// 14. tenant_users
//
// Un usuario puede tener distintos roles en el mismo tenant.
// Por ejemplo, owner y professional.
// ============================================================

db.createCollection("tenant_users", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"keycloak_user_id",
"role",
"status",
"synced_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: {
bsonType: "string",
minLength: 1
},
keycloak_user_id: {
bsonType: "string",
minLength: 1
},
role: {
bsonType: "string",
enum: ["owner", "professional", "client"]
},
status: {
bsonType: "string",
enum: ["active", "revoked"]
},
synced_at: { bsonType: "date" }
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.tenant_users.createIndex(
{ tenant_id: 1, keycloak_user_id: 1, role: 1 },
{
unique: true,
name: "uq_tenant_users_membership_role"
}
);

// ============================================================
// 15. payout_accounts
// Las cuentas se almacenan tokenizadas, no como números bancarios.
// ============================================================

db.createCollection("payout_accounts", {
validator: {
$jsonSchema: {
bsonType: "object",
required: [
"tenant_id",
"provider",
"account_type",
"account_token",
"account_last4",
"currency",
"verification_status",
"is_default",
"version",
"created_by",
"updated_by",
"deleted_at",
"created_at",
"updated_at"
],
properties: {
_id: { bsonType: "objectId" },
tenant_id: {
bsonType: "string",
minLength: 1
},
provider: providerSchema,
account_type: {
bsonType: "string",
enum: ["bank_account", "digital_wallet"]
},
account_token: {
bsonType: "string",
minLength: 1
},
account_last4: {
bsonType: "string",
pattern: "^[0-9]{4}$"
},
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
verification_status: {
bsonType: "string",
enum: ["pending", "verified", "rejected"]
},
is_default: { bsonType: "bool" },
...auditFields,
...softDeleteField
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payout_accounts.createIndex(
{ tenant_id: 1, is_default: 1 },
{
unique: true,
partialFilterExpression: {
is_default: true,
deleted_at: null
},
name: "uq_payout_accounts_default"
}
);

db.payout_accounts.createIndex(
{ tenant_id: 1, provider: 1, account_token: 1 },
{
unique: true,
name: "uq_payout_accounts_token"
}
);

// ============================================================
// 16. payouts
//
// Formula de dominio que debe validar la Lambda:
// net_amount = gross_amount - commission_amount - refund_amount - debt_amount
// Los valores se guardan no negativos; el resultado neto debe ser >= 0.
// ============================================================

db.createCollection("payouts", {
validator: {
\$jsonSchema: {
bsonType: "object",

required: $$
"tenant_id",
"payout_account_id",
"provider",
"period_start",
"period_end",
"gross_amount",
"commission_amount",
"refund_amount",
"debt_amount",
"net_amount",
"currency",
"status",
"version",
"created_by",
"updated_by",
"requested_at",
"created_at",
"updated_at"
$$,

properties: {
\_id: { bsonType: "objectId" },
tenant_id: {
bsonType: "string",
minLength: 1
},
payout_account_id: { bsonType: "objectId" },
provider: providerSchema,
period_start: { bsonType: "date" },
period_end: { bsonType: "date" },
gross_amount: moneySchema,
commission_amount: moneySchema,
refund_amount: moneySchema,
debt_amount: moneySchema,
net_amount: moneySchema,
currency: {
bsonType: "string",
enum: ["COP", "USD"]
},
status: {
bsonType: "string",

enum: $$
"pending",
"processing",
"completed",
"failed",
"cancelled"
$$

},
provider_reference: { bsonType: "string" },
requested_at: { bsonType: "date" },
completed_at: { bsonType: "date" },
...auditFields
}
}
},
validationLevel: "strict",
validationAction: "error"
});

db.payouts.createIndex(
{ tenant_id: 1, period_start: 1, period_end: 1 },
{
unique: true,
name: "uq_payouts_tenant_period"
}
);

db.payouts.createIndex(
{ tenant_id: 1, status: 1, created_at: -1 },
{
name: "idx_payouts_status"
}
);

db.payouts.createIndex(
{ provider: 1, provider_reference: 1 },
{
unique: true,
partialFilterExpression: {
provider_reference: { \$exists: true }
},
name: "uq_payouts_provider_reference"
}
);

// ============================================================
// Pre/post-imágenes para colecciones mutables que se auditan.
// Change Streams puede usar pre/post imágenes cuando están habilitadas.
// ============================================================

$$
"plans",
"tenants",
"services",
"professionals",
"appointments",
"availability_blocks",
"payment_transactions",
"payout_accounts",
"payouts"
$$.forEach((collectionName) => {

db.runCommand({
collMod: collectionName,
changeStreamPreAndPostImages: {
enabled: true
}
});
});

print("✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.");

Te anexo el anterior como ejemplo.

Preparé el documento completo del **modelo de datos de ReservaYa** en formato Markdown, incluyendo:

- Las 16 colecciones y sus campos.
- Tipos de datos e índices.
- Relaciones lógicas entre entidades.
- Reglas de multi-tenancy, OCC, soft delete e idempotencia.
- Flujos de reservas, bloqueos, pagos, Ledger, cancelaciones y liquidaciones.
- Archivado en Cloudflare R2.
- Compatibilidad con los requisitos funcionales y no funcionales del SRS.
- Límites de lo que debe implementarse en las Lambdas y servicios externos.

También incorporé una precisión importante: los TTL parciales no deben usarse como mecanismo general de archivado en colecciones normales; el archivado a R2 debe ejecutarse y verificarse mediante EventBridge y Lambda antes de cualquier purga.[^27_1][^27_2]

El archivo está disponible como **modelo_datos_reservaya.md**.

<span style="display:none">[^27_3]</span>

<div align="center">⁂</div>

[^27_1]: https://www.mongodb.com/docs/manual/core/index-ttl/

[^27_2]: https://www.mongodb.com/docs/v8.0/core/index-partial/

[^27_3]: Modelo-de-Datos-ReservaYa-v2-Auditado.pdf


---

# Quiero eliminar la base de datos, indices y demás desde mogosh, que comando uso

Para eliminar por completo la base de datos `reservaya` desde **mongosh**, incluyendo todas las colecciones, documentos, validadores e índices, conéctate al clúster, selecciona la base y ejecuta `dropDatabase()`.

```javascript
use("reservaya");
db.dropDatabase();
```

MongoDB eliminará automáticamente:

- Todas las colecciones de `reservaya`.
- Todos los documentos.
- Todos los índices creados manualmente.
- Validadores `$jsonSchema`.
- Configuraciones de colección, incluidas pre/post-images habilitadas mediante `collMod`.
- Metadatos propios de esa base.


## Verificación

Antes de borrar, puedes verificar la base seleccionada y sus colecciones:

```javascript
db.getName();
show collections;
```

Deberías ver:

```text
reservaya
```

y luego las colecciones como `appointments`, `services`, `ledger`, `time_slots`, etc.

Después de ejecutar el borrado:

```javascript
db.dropDatabase();
```

debería responder algo parecido a:

```javascript
{ ok: 1, dropped: "reservaya" }
```

Comprueba que desapareció:

```javascript
show dbs;
```

La base normalmente ya no aparecerá si no contiene datos.

## Comando desde terminal

Si quieres hacerlo sin entrar al modo interactivo de `mongosh`:

```bash
mongosh "mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/reservaya" \
  --eval 'db.dropDatabase()'
```

```
Sustituye `<user>`, `<pass>` y `<cluster>` por tus credenciales y host de Atlas.
```


## Advertencia

`db.dropDatabase()` es irreversible: borra el esquema y todos los datos de `reservaya`. Si solo quieres reiniciar una colección puntual, usa:

```javascript
db.appointments.drop();
```

Eso borra la colección `appointments` y todos sus índices, pero conserva el resto de la base.

---

# No, quiero eliminar la primera, y crearla nuevamente con las correcciones

Entiendo: quieres borrar **la primera base de datos/esquema que ya creaste en Atlas** y luego volver a crear `reservaya` usando el script corregido más reciente.

Hazlo en este orden.

## 1. Conéctate a Atlas

En tu terminal:

```bash
mongosh "mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/"
```

También puedes copiar el comando de conexión desde Atlas:

```text
Database → Connect → MongoDB Shell
```


## 2. Identifica la base anterior

Dentro de `mongosh`, ejecuta:

```javascript
show dbs;
```

Luego selecciona la base que deseas borrar. Si la primera se llamaba `reservaya`, ejecuta:

```javascript
use("reservaya");
```

Confirma las colecciones existentes:

```javascript
db.getName();
show collections;
```

Deberías ver colecciones de tu primer intento, por ejemplo:

```text
appointments
ledger
plans
professionals
services
tenants
time_slots
```


## 3. Borra la base anterior

Cuando hayas confirmado que estás sobre la base correcta:

```javascript
db.dropDatabase();
```

La salida esperada es similar a:

```javascript
{ ok: 1, dropped: "reservaya" }
```

Esto elimina completamente la versión anterior de `reservaya`:

- Colecciones antiguas.
- Documentos de prueba.
- Índices.
- Validadores.
- Pre/post-images configuradas.
- Configuración de cada colección.

No necesitas borrar los índices por separado: al eliminar la base desaparecen con sus colecciones.

## 4. Verifica que quedó eliminada

Ejecuta:

```javascript
show dbs;
```

O intenta listar sus colecciones:

```javascript
use("reservaya");
show collections;
```

La lista debería estar vacía.

Ten presente que MongoDB puede volver a mostrar `reservaya` temporalmente si acabas de ejecutar `use("reservaya")`, pero no existirá realmente hasta que se inserte información o se cree una colección.

## 5. Ejecuta el script corregido

Guarda el script final en un archivo local, por ejemplo:

```text
setup-reservaya-atlas.js
```

Sal de `mongosh`:

```javascript
exit
```

Y ejecútalo desde la terminal:

```bash
mongosh "mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/reservaya" \
  --file setup-reservaya-atlas.js
```

El argumento `/reservaya` selecciona la base donde se crearán las colecciones. El script también contiene:

```javascript
use("reservaya");
```

por lo que ambas cosas son compatibles.

Al final deberías recibir:

```text
✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.
```


## 6. Comprueba el nuevo esquema

Vuelve a conectarte:

```bash
mongosh "mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/reservaya"
```

Después ejecuta:

```javascript
show collections;
```

Deberías ver estas 16 colecciones:

```text
appointments
audit_logs
availability_blocks
ledger
notifications
payment_transactions
payout_accounts
payouts
plans
platform_users
professionals
services
tenants
tenant_users
time_slots
whatsapp_conversations
```

Para verificar los índices de una colección importante:

```javascript
db.time_slots.getIndexes();
```

Deberías encontrar el índice único:

```javascript
uq_time_slots_professional_start
```

Para comprobar el validador de una colección:

```javascript
db.getCollectionInfos({ name: "appointments" })[0].options.validator;
```


## Si quieres hacerlo de una vez

Desde la terminal, primero borra la base anterior:

```bash
mongosh "mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/reservaya" \
  --eval 'db.dropDatabase()'
```

Y luego crea el modelo actualizado:

```bash
mongosh "mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/reservaya" \
  --file setup-reservaya-atlas.js
```

No ejecutes ambos comandos sin revisar que la cadena apunta al clúster y a la base correctos. `db.dropDatabase()` elimina irreversiblemente el esquema anterior y todos los datos que contenga.

---

# Y para volverla a crear

Para volver a crearla, ejecuta nuevamente el archivo JavaScript del esquema después de haber eliminado la base. Como tu script contiene `use("reservaya")`, creará la base, las 16 colecciones, validadores, índices y configuraciones de Change Streams.

## Opción recomendada: desde la terminal

1. Guarda el script final con este nombre:
```text
setup-reservaya-atlas.js
```

2. Ubícate en la carpeta donde está el archivo:
```bash
cd /ruta/donde/guardaste/el/script
```

3. Ejecútalo contra tu clúster Atlas:
```bash
mongosh "mongodb+srv://<USUARIO>:<CONTRASEÑA>@<CLUSTER>.mongodb.net/reservaya" \
  --file setup-reservaya-atlas.js
```

Ejemplo de forma genérica:

```bash
mongosh "mongodb+srv://mi_usuario:mi_password@cluster0.xxxxx.mongodb.net/reservaya" \
  --file setup-reservaya-atlas.js
```

`mongosh --file` ejecuta el archivo JavaScript en el clúster conectado; es la forma adecuada de correr el script completo de creación de colecciones e índices.[^30_1][^30_2]

Al finalizar, tu script debe mostrar:

```text
✅ Base de datos 'reservaya' creada con 16 colecciones, validadores e índices.
```


## Opción desde `mongosh`

Si ya entraste a la consola de MongoDB Shell, por ejemplo:

```bash
mongosh "mongodb+srv://<USUARIO>:<CONTRASEÑA>@<CLUSTER>.mongodb.net/"
```

carga y ejecuta el archivo con:

```javascript
load("setup-reservaya-atlas.js");
```

Si el archivo está en otra carpeta, usa la ruta correspondiente:

```javascript
load("/ruta/completa/setup-reservaya-atlas.js");
```

En Windows, por ejemplo:

```javascript
load("C:/Users/Stiventh/Documents/ReservaYa/setup-reservaya-atlas.js");
```

La función `load()` ejecuta un archivo JavaScript desde la sesión abierta de `mongosh`.[^30_2][^30_1]

## Verifica que se creó correctamente

Conéctate de nuevo o continúa en `mongosh`:

```javascript
use("reservaya");
show collections;
```

Deberías ver las 16 colecciones:

```text
appointments
audit_logs
availability_blocks
ledger
notifications
payment_transactions
payout_accounts
payouts
plans
platform_users
professionals
services
tenants
tenant_users
time_slots
whatsapp_conversations
```

Comprueba el índice anti-cruce:

```javascript
db.time_slots.getIndexes();
```

Debes encontrar:

```text
uq_time_slots_professional_start
```

Verifica el validador de citas:

```javascript
db.getCollectionInfos({ name: "appointments" })[^30_0].options.validator;
```

Y revisa que los Change Stream pre/post-images estén habilitados:

```javascript
db.getCollectionInfos({ name: "appointments" })[^30_0].options.changeStreamPreAndPostImages;
```

La respuesta esperada debería incluir:

```javascript
{ enabled: true }
```


## Secuencia completa: borrar y crear

Si quieres hacerlo todo desde terminal, ejecuta primero:

```bash
mongosh "mongodb+srv://<USUARIO>:<CONTRASEÑA>@<CLUSTER>.mongodb.net/reservaya" \
  --eval 'db.dropDatabase()'
```

Luego ejecuta inmediatamente el script:

```bash
mongosh "mongodb+srv://<USUARIO>:<CONTRASEÑA>@<CLUSTER>.mongodb.net/reservaya" \
  --file setup-reservaya-atlas.js
```

No uses `db.createCollection()` manualmente uno por uno: tu archivo ya contiene toda la definición del esquema, validadores e índices.

<span style="display:none">[^30_10][^30_3][^30_4][^30_5][^30_6][^30_7][^30_8][^30_9]</span>

<div align="center">⁂</div>

[^30_1]: https://www.mongodb.com/docs/mongodb-shell/write-scripts/

[^30_2]: https://www.mongodb.com/docs/manual/reference/method/

[^30_3]: https://www.mongodb.com/docs/mongodb-shell/

[^30_4]: https://stackoverflow.com/questions/8743385/running-a-script-having-mongodb-queries-from-mongodb-shell

[^30_5]: https://www.mongodb.com/docs/manual/reference/method/db.collection.createIndex

[^30_6]: https://www.mongodb.com/docs/manual/reference/method/db.collection.createIndexes

[^30_7]: https://oneuptime.com/blog/post/2026-03-31-mongodb-mongosh-scripting/view

[^30_8]: https://oneuptime.com/blog/post/2026-03-31-mongodb-how-to-write-and-execute-scripts-in-mongosh/view

[^30_9]: https://oneuptime.com/blog/post/2026-03-31-mongodb-mongosh-effectively/view

[^30_10]: https://bwgjoseph.com/learn-how-to-connect-and-run-script-on-mongosh

