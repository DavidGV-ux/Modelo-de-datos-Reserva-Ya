import { afterEach, vi } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import Swal from 'sweetalert2';
import { AuthService } from '../../../../core/auth/auth.service';
import { saveReturnUrl } from '../../../../core/auth/return-url';
import { RegisterPage } from './register.page';

describe('RegisterPage — reanudación tras salir del registro', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('rechaza contraseñas que Keycloak no aceptaría antes de enviar el registro', () => {
    TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        { provide: AuthService, useValue: { login: () => undefined } },
        { provide: Router, useValue: { navigateByUrl: async () => true } },
      ],
    });

    const fixture = TestBed.createComponent(RegisterPage);
    const password = (fixture.componentInstance as any).form.controls.password;
    password.setValue('Secreta123');
    expect(password.hasError('complexity')).toBe(true);
    password.setValue('Secreta123!');
    expect(password.hasError('complexity')).toBe(false);
  });

  it('EMAIL_TAKEN no inicia sesión con la clave del formulario', async () => {
    const loginWithPassword = vi.fn(async () => true);
    vi.spyOn(Swal, 'fire').mockResolvedValue({} as any);
    TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        { provide: AuthService, useValue: { loginWithPassword, login: () => undefined } },
        { provide: Router, useValue: { navigateByUrl: async () => true } },
      ],
    });

    const fixture = TestBed.createComponent(RegisterPage);
    const page = fixture.componentInstance as any;
    page.registerEmail.set('ana@test.com');
    page.registerPassword.set('clave-del-formulario');

    await page.onError('EMAIL_TAKEN');

    expect(loginWithPassword).not.toHaveBeenCalled();
    expect(page.step()).toBe('form');
    expect(page.form.controls.email.hasError('taken')).toBe(true);
    expect(page.registerPassword()).toBe('clave-del-formulario');
  });

  it('al volver de WhatsApp comprueba el estado sin esperar al siguiente intervalo', async () => {
    const navigateByUrl = async () => true;
    TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        {
          provide: AuthService,
          useValue: {
            loginWithPassword: async () => true,
            login: () => undefined,
          },
        },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });

    const fixture = TestBed.createComponent(RegisterPage);
    const page = fixture.componentInstance as any;
    const http = TestBed.inject(HttpTestingController);
    page.verificationToken.set('p1');
    page.registerEmail.set('ana@test.com');
    page.registerPassword.set('secreta123');
    page.step.set('code');

    page.startVerificationPolling();
    http.match((req) => req.url.includes('verify-status')).forEach((req) =>
      req.flush({ completed: false, verified: false }),
    );

    document.dispatchEvent(new Event('visibilitychange'));

    const pending = http.match((req) => req.url.includes('verify-status'));
    expect(pending).toHaveLength(1);
    pending[0].flush({ completed: true, verified: true });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(page.step()).toBe('verified');
    page.stopVerificationPolling();
  });

  it('el botón abre wa.me en pestaña nueva con el mensaje predefinido', () => {
    TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        { provide: AuthService, useValue: { login: () => undefined } },
        { provide: Router, useValue: { navigateByUrl: async () => true } },
      ],
    });

    TestBed.inject(TranslateService).setTranslation('es', {
      auth: { register: { whatsapp_verify_message: 'Verifica tu cuenta con {{code}}' } },
    });
    const fixture = TestBed.createComponent(RegisterPage);
    const page = fixture.componentInstance as any;
    page.code.set('RY-abc123');
    page.step.set('code');
    fixture.detectChanges();

    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('.whatsapp-verify a');
    expect(link).toBeTruthy();
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\d+\?text=/);
    expect(decodeURIComponent(link.getAttribute('href') || '')).toContain('Verifica tu cuenta con RY-abc123');
  });

  it('al completarse la verificación hace login y navega a /app', async () => {
    const loginCalls: Array<[string, string]> = [];
    const navigationCalls: Array<[string, { replaceUrl: boolean }]> = [];
    const loginWithPassword = async (email: string, password: string) => {
      loginCalls.push([email, password]);
      return true;
    };
    const navigateByUrl = async (url: string, options: { replaceUrl: boolean }) => {
      navigationCalls.push([url, options]);
      return true;
    };
    TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        { provide: AuthService, useValue: { loginWithPassword, login: () => undefined } },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });

    const fixture = TestBed.createComponent(RegisterPage);
    const page = fixture.componentInstance as any;
    const http = TestBed.inject(HttpTestingController);
    page.verificationToken.set('p2');
    page.registerEmail.set('ana@test.com');
    page.registerPassword.set('Secreta123!');
    page.step.set('code');

    page.startVerificationPolling();
    http.match((req) => req.url.includes('verify-status')).forEach((req) =>
      req.flush({ completed: false, verified: false }),
    );
    document.dispatchEvent(new Event('visibilitychange'));
    const pending = http.match((req) => req.url.includes('verify-status'));
    expect(pending).toHaveLength(1);
    pending[0].flush({ completed: true, verified: true });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(loginCalls).toEqual([['ana@test.com', 'Secreta123!']]);
    expect(navigationCalls).toEqual([['/app', { replaceUrl: true }]]);
    page.stopVerificationPolling();
  });

  it('vuelve a la reserva tras verificar el registro que empezó desde reservar', async () => {
    saveReturnUrl('/cafe/reservar?servicio=abc');
    const navigationCalls: string[] = [];
    TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        { provide: AuthService, useValue: { loginWithPassword: async () => true, login: () => undefined } },
        { provide: Router, useValue: { navigateByUrl: async (url: string) => navigationCalls.push(url) && true } },
      ],
    });

    const fixture = TestBed.createComponent(RegisterPage);
    const page = fixture.componentInstance as any;
    const http = TestBed.inject(HttpTestingController);
    page.verificationToken.set('p3');
    page.registerEmail.set('ana@test.com');
    page.registerPassword.set('Secreta123!');
    page.step.set('code');

    page.startVerificationPolling();
    http.match((req) => req.url.includes('verify-status')).forEach((req) =>
      req.flush({ completed: false, verified: false }),
    );
    document.dispatchEvent(new Event('visibilitychange'));
    http.match((req) => req.url.includes('verify-status'))[0].flush({ completed: true, verified: true });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(navigationCalls).toEqual(['/cafe/reservar?servicio=abc']);
    page.stopVerificationPolling();
  });
});
