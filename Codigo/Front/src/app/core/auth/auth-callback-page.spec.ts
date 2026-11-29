import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthCallbackPage } from './auth-callback-page';
import { AuthService } from './auth.service';

describe('AuthCallbackPage — destino tras iniciar sesión', () => {
  it('entra al panel en /app, no a la portada pública con el botón de crear cuenta', async () => {
    const navigateByUrl = vi.fn(async () => true);
    TestBed.configureTestingModule({
      imports: [AuthCallbackPage],
      providers: [
        { provide: AuthService, useValue: { ready: Promise.resolve() } },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });

    const fixture = TestBed.createComponent(AuthCallbackPage);
    fixture.detectChanges();
    await Promise.resolve();

    expect(navigateByUrl).toHaveBeenCalledWith('/app');
  });
});
