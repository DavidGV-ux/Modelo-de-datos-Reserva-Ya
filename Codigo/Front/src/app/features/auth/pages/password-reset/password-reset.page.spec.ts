import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { PasswordResetPage } from './password-reset.page';

describe('PasswordResetPage — recuperación con código de WhatsApp', () => {
  let http: HttpTestingController;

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
    page.phone.setValue('+573001112233');

    page.requestCode();
    const req = http.expectOne('/api/public/auth/password-reset/request');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ phone: '+573001112233' });
    req.flush({ ok: true, retryAfterSeconds: 240 });

    expect(page.step()).toBe('code');
    fixture.destroy();
  });

  it('compara el código antes de dejar escribir la clave nueva', () => {
    const fixture = TestBed.createComponent(PasswordResetPage);
    const page = fixture.componentInstance as any;
    page.phone.setValue('+573001112233');
    page.code.setValue('123456');

    page.verifyCode();
    const req = http.expectOne('/api/public/auth/password-reset/verify');
    expect(req.request.body).toEqual({ phone: '+573001112233', code: '123456' });
    req.flush({ ok: true });

    expect(page.step()).toBe('password');
    fixture.destroy();
  });

  it('guarda la clave nueva con el código ya verificado', () => {
    const fixture = TestBed.createComponent(PasswordResetPage);
    const page = fixture.componentInstance as any;
    page.phone.setValue('+573001112233');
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
