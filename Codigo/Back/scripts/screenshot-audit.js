const { chromium } = require('/Users/davidgalvis/NexFitQA/node_modules/playwright');
const path = require('path');

const OUT = '/Users/davidgalvis/Desktop/corecciones ReservaYa/screenshots';
const FRONT = 'https://djbfmoum5t7ct.cloudfront.net';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();

  await page.goto(FRONT, { waitUntil: 'networkidle', timeout: 60000 });
  await page.screenshot({ path: path.join(OUT, '01-landing.png'), fullPage: false });
  console.log('1 landing ok');

  await page.goto(FRONT + '/crear-cuenta', { waitUntil: 'networkidle', timeout: 60000 });
  await page.screenshot({ path: path.join(OUT, '02-register-empty.png'), fullPage: false });
  console.log('2 register empty ok');

  await page.fill('input[formControlName="firstName"]', 'Test');
  await page.fill('input[formControlName="lastName"]', 'User');
  await page.fill('input[formControlName="email"]', 'testweak@example.com');
  await page.fill('input[formControlName="phone"]', '3001234567');
  await page.fill('input[formControlName="password"]', '12345678');
  await page.fill('input[formControlName="confirmPassword"]', '12345678');
  const checkbox = await page.$('input[formControlName="habeasDataConsent"]');
  if (checkbox) await checkbox.check();
  await page.screenshot({ path: path.join(OUT, '03-weak-password-filled.png'), fullPage: false });
  await page.click('button[type="submit"]');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, '04-weak-password-rejected.png'), fullPage: false });
  console.log('3/4 weak password ok');

  await page.goto(FRONT + '/crear-cuenta', { waitUntil: 'networkidle', timeout: 60000 });
  await page.fill('input[formControlName="firstName"]', '<script>alert(1)</script>');
  await page.fill('input[formControlName="lastName"]', 'User');
  await page.fill('input[formControlName="email"]', 'xsstest@example.com');
  await page.fill('input[formControlName="phone"]', '3001234567');
  await page.fill('input[formControlName="password"]', 'Clave1234');
  await page.fill('input[formControlName="confirmPassword"]', 'Clave1234');
  const cb2 = await page.$('input[formControlName="habeasDataConsent"]');
  if (cb2) await cb2.check();
  await page.screenshot({ path: path.join(OUT, '05-xss-name-filled.png'), fullPage: false });
  await page.click('button[type="submit"]');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, '06-xss-name-rejected.png'), fullPage: false });
  console.log('5/6 xss ok');

  await page.goto(FRONT + '/historial', { waitUntil: 'networkidle', timeout: 60000 });
  await page.screenshot({ path: path.join(OUT, '07-history-unauth.png'), fullPage: false });
  console.log('7 history unauth ok');

  await page.goto(FRONT + '/login', { waitUntil: 'networkidle', timeout: 60000 });
  await page.screenshot({ path: path.join(OUT, '08-login.png'), fullPage: false });
  console.log('8 login ok');

  await browser.close();
  console.log('ALL SCREENSHOTS DONE');
})();