import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { PasswordResetPage } from './password-reset.page';

describe('PasswordResetPage — recuperación con código de WhatsApp', () => {
  let http: HttpTestingController;

  const prepare = (page: any): void => {
    page.countries.set([{ isoCode: 'CO', name: 'Colombia', phonecode: '57', flag: '' }]);
    page.phoneCountry.set('CO');
    page.phone.setValue('3001112233');
    page.captcha.setValue(String(page.captchaA() + page.captchaB()));
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PasswordResetPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideRouter([]),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('pide el código al número verificado y pasa al paso del código', () => {
    const fixture = TestBed.createComponent(PasswordResetPage);
    const page = fixture.componentInstance as any;
    prepare(page);

    page.requestCode();
    const req = http.expectOne('/api/public/auth/password-reset/request');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ phone: '+573001112233' });
    req.flush({ ok: true, retryAfterSeconds: 240 });

    expect(page.step()).toBe('code');
    fixture.destroy();
  });

  it('el formulario envía por Angular y no recarga la página', () => {
    const fixture = TestBed.createComponent(PasswordResetPage);
    const page = fixture.componentInstance as any;
    prepare(page);
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector('form') as HTMLFormElement;
    const event = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    const req = http.expectOne('/api/public/auth/password-reset/request');
    expect(req.request.body).toEqual({ phone: '+573001112233' });
    req.flush({ ok: true, retryAfterSeconds: 240 });
    expect(page.step()).toBe('code');
    fixture.destroy();
  });

  it('usa el indicativo del país seleccionado', () => {
    const fixture = TestBed.createComponent(PasswordResetPage);
    const page = fixture.componentInstance as any;
    prepare(page);
    page.countries.set([{ isoCode: 'MX', name: 'México', phonecode: '52', flag: '' }]);
    page.phoneCountry.set('MX');

    page.requestCode();
    const req = http.expectOne('/api/public/auth/password-reset/request');
    expect(req.request.body).toEqual({ phone: '+523001112233' });
    req.flush({ ok: true, retryAfterSeconds: 240 });
    fixture.destroy();
  });

  it('solo deja dígitos en el teléfono', () => {
    const fixture = TestBed.createComponent(PasswordResetPage);
    const page = fixture.componentInstance as any;
    const input = { value: 'a3b0-0 111(22)33xx' } as HTMLInputElement;
    page.onPhoneInput({ target: input });

    expect(page.phone.value).toBe('3001112233');
    expect(input.value).toBe('3001112233');
    fixture.destroy();
  });

  it('no envía el código si el captcha está mal', () => {
    const fixture = TestBed.createComponent(PasswordResetPage);
    const page = fixture.componentInstance as any;
    prepare(page);
    page.captcha.setValue('99');
    page.showMessage = () => Promise.resolve();

    page.requestCode();
    http.expectNone('/api/public/auth/password-reset/request');
    expect(page.step()).toBe('phone');
    fixture.destroy();
  });

  it('compara el código antes de dejar escribir la clave nueva', () => {
    const fixture = TestBed.createComponent(PasswordResetPage);
    const page = fixture.componentInstance as any;
    prepare(page);
    page.code.setValue('123456');

    page.verifyCode();
    const req = http.expectOne('/api/public/auth/password-reset/verify');
    expect(req.request.body).toEqual({ phone: '+573001112233', code: '123456' });
    req.flush({ ok: true });

    expect(page.step()).toBe('password');
    fixture.destroy();
  });

  it('informa cuando la clave nueva ya fue usada', () => {
    const fixture = TestBed.createComponent(PasswordResetPage);
    const page = fixture.componentInstance as any;
    prepare(page);
    page.code.setValue('123456');
    page.password.setValue('NuevaClave123!');
    page.confirmPassword.setValue('NuevaClave123!');
    const shown: string[] = [];
    page.showMessage = (key: string) => {
      shown.push(key);
      return Promise.resolve();
    };

    page.confirm();
    const req = http.expectOne('/api/public/auth/password-reset/confirm');
    req.flush(
      { error: { code: 'PASSWORD_REUSED' } },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(shown).toEqual(['auth.reset.error_password_reused']);
    fixture.destroy();
  });

  it('guarda la clave nueva con el código ya verificado', () => {
    const fixture = TestBed.createComponent(PasswordResetPage);
    const page = fixture.componentInstance as any;
    prepare(page);
    page.code.setValue('123456');
    page.password.setValue('NuevaClave123!');
    page.confirmPassword.setValue('NuevaClave123!');

    page.confirm();
    const req = http.expectOne('/api/public/auth/password-reset/confirm');
    expect(req.request.body).toEqual({
      phone: '+573001112233',
      code: '123456',
      password: 'NuevaClave123!',
      confirmPassword: 'NuevaClave123!',
    });
    req.flush({ ok: true });

    expect(page.step()).toBe('done');
    fixture.destroy();
  });
});
