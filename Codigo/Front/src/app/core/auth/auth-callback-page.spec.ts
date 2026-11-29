import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthCallbackPage } from './auth-callback-page';
import { AuthService } from './auth.service';
import { saveReturnUrl } from './return-url';

const session = (roles: string[] = []) =>
  signal({ roles, tenantIds: [], name: null, email: null });

describe('AuthCallbackPage — destino tras iniciar sesión', () => {
  it('entra al panel en /app, no a la portada pública con el botón de crear cuenta', async () => {
    sessionStorage.clear();
    const navigateByUrl = vi.fn(async () => true);
    TestBed.configureTestingModule({
      imports: [AuthCallbackPage],
      providers: [
        { provide: AuthService, useValue: { ready: Promise.resolve(), session: session() } },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });

    const fixture = TestBed.createComponent(AuthCallbackPage);
    fixture.detectChanges();
    await Promise.resolve();

    expect(navigateByUrl).toHaveBeenCalledWith('/app');
  });

  it('vuelve a la reserva cuando el login viene de una página de reserva', async () => {
    sessionStorage.clear();
    saveReturnUrl('/cafe/reservar?servicio=abc');
    const navigateByUrl = vi.fn(async () => true);
    TestBed.configureTestingModule({
      imports: [AuthCallbackPage],
      providers: [
        { provide: AuthService, useValue: { ready: Promise.resolve(), session: session() } },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });

    const fixture = TestBed.createComponent(AuthCallbackPage);
    fixture.detectChanges();
    await Promise.resolve();

    expect(navigateByUrl).toHaveBeenCalledWith('/cafe/reservar?servicio=abc');
    sessionStorage.clear();
  });

  it('lleva al panel admin cuando el usuario tiene ry_admin y no hay returnUrl', async () => {
    sessionStorage.clear();
    const navigateByUrl = vi.fn(async () => true);
    TestBed.configureTestingModule({
      imports: [AuthCallbackPage],
      providers: [
        { provide: AuthService, useValue: { ready: Promise.resolve(), session: session(['ry_admin']) } },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });

    const fixture = TestBed.createComponent(AuthCallbackPage);
    fixture.detectChanges();
    await Promise.resolve();

    expect(navigateByUrl).toHaveBeenCalledWith('/app/admin');
  });
});
