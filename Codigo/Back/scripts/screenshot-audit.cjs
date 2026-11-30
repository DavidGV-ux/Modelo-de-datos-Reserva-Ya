const { chromium } = require('/Users/davidgalvis/NexFitQA/node_modules/playwright');
const path = require('path');

const OUT = '/Users/davidgalvis/Desktop/corecciones ReservaYa/screenshots';
const FRONT = 'https://djbfmoum5t7ct.cloudfront.net';

async function settle(page, ms = 700) {
  try {
    await page.evaluate(() => document.fonts.ready);
  } catch {
    // el contexto puede destruirse durante una navegación
  }
  await page.waitForTimeout(ms);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    locale: 'es-CO',
  });
  // Forzar español antes de cargar la app
  await ctx.addInitScript(() => {
    try { localStorage.setItem('ry_lang', 'es'); } catch (e) {}
  });
  const page = await ctx.newPage();

  await page.goto(FRONT, { waitUntil: 'networkidle', timeout: 90000 });
  await settle(page, 1200);
  await page.screenshot({ path: path.join(OUT, '01-landing.png') });
  console.log('1 landing ok');

  await page.goto(FRONT + '/crear-cuenta', { waitUntil: 'networkidle', timeout: 90000 });
  await settle(page, 1200);
  await page.screenshot({ path: path.join(OUT, '02-register-empty.png') });
  console.log('2 register empty ok');

  // --- H-A02: contraseña débil ---
  await page.fill('input[formControlName="firstName"]', 'Test');
  await page.fill('input[formControlName="lastName"]', 'Usuario');
  await page.fill('input[formControlName="email"]', 'testweak@example.com');
  await page.fill('input[formControlName="phone"]', '3001234567');
  await page.fill('input[formControlName="password"]', '12345678');
  await page.fill('input[formControlName="confirmPassword"]', '12345678');
  await page.locator('mat-checkbox').first().click();
  await settle(page, 900);
  await page.screenshot({ path: path.join(OUT, '03-weak-password-filled.png') });
  await page.click('button[type="submit"]');
  await page.waitForSelector('.swal2-popup', { timeout: 15000 }).catch(() => {});
  await settle(page, 800);
  await page.screenshot({ path: path.join(OUT, '04-weak-password-rejected.png') });
  console.log('3/4 weak password ok');

  // --- H-A03: XSS en nombre ---
  await page.goto(FRONT + '/crear-cuenta', { waitUntil: 'networkidle', timeout: 90000 });
  await settle(page, 1000);
  await page.fill('input[formControlName="firstName"]', '<script>alert(1)</script>');
  await page.fill('input[formControlName="lastName"]', 'Usuario');
  await page.fill('input[formControlName="email"]', 'xsstest@example.com');
  await page.fill('input[formControlName="phone"]', '3001234567');
  await page.fill('input[formControlName="password"]', 'Clave1234');
  await page.fill('input[formControlName="confirmPassword"]', 'Clave1234');
  await page.locator('mat-checkbox').first().click();
  await settle(page, 900);
  await page.screenshot({ path: path.join(OUT, '05-xss-name-filled.png') });
  await page.click('button[type="submit"]');
  await page.waitForSelector('.swal2-popup', { timeout: 15000 }).catch(() => {});
  await settle(page, 800);
  await page.screenshot({ path: path.join(OUT, '06-xss-name-rejected.png') });
  console.log('5/6 xss ok');

  // --- H-A08: historial sin autenticación ---
  await page.goto(FRONT + '/demo-cafe/mi-historial', { waitUntil: 'networkidle', timeout: 90000 });
  await settle(page, 1500);
  await page.screenshot({ path: path.join(OUT, '07-history-unauth.png') });
  console.log('7 history unauth ok');

  // --- Login (Keycloak) ---
  await page.goto(FRONT, { waitUntil: 'networkidle', timeout: 90000 });
  await settle(page, 1000);
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle', timeout: 60000 }).catch(() => {}),
    page.getByRole('button', { name: /iniciar sesión/i }).first().click(),
  ]);
  await settle(page, 2000);
  await page.screenshot({ path: path.join(OUT, '08-login.png') });
  console.log('8 login ok');

  await browser.close();
  console.log('ALL SCREENSHOTS DONE');
})();
