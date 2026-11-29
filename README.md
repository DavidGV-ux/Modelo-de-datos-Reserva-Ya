![CI](https://github.com/DavidGV-ux/Modelo-de-datos-Reserva-Ya/actions/workflows/ci.yml/badge.svg)

# ReservaYa · Modelo de datos

Proyecto de Ingeniería de Software I (UPTC Sogamoso). ReservaYa es una plataforma de reservas para negocios de servicios (barberías, spas, consultorios) con backend hexagonal en TypeScript, frontend Angular y servicios de WhatsApp.

## Estructura

- `Codigo/Back`: API y lógica de dominio en Node.js + TypeScript (MongoDB, Keycloak, Wompi/PayU).
- `Codigo/Front`: aplicación Angular con SSR.
- `Codigo/ReservaYa-Whatsapp`: servicio de webhook de WhatsApp.
- `docs`: documentación del proyecto.

## Integración continua

El workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) se ejecuta en cada push a `main` y en cada Pull Request con tres jobs:

- `validar`: compila el Back (`npm run build`) y corre sus pruebas unitarias.
- `front (test + build)`: ejecuta las pruebas y compila la app Angular.
- `scan-secrets`: busca secretos versionados con gitleaks.

Para reproducir los jobs del Back localmente:

```bash
cd Codigo/Back
npm ci
npm run build
npx vitest run test/unit
```

## Operaciones

El [runbook de infraestructura](Codigo/Back/docs/RUNBOOK-INFRA.md) documenta despliegue, rollback, backups, credenciales, monitoreo y troubleshooting.
