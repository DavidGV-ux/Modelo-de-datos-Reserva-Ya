import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { OAuthService } from 'angular-oauth2-oidc';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { environment } from '../config/environment';
import { auth401Interceptor } from './auth-401.interceptor';

describe('auth401Interceptor', () => {
  const url = `${environment.apiBaseUrl}/me/tenants`;
  let http: HttpTestingController;
  let refreshToken: ReturnType<typeof vi.fn>;
  let logout: ReturnType<typeof vi.fn>;
  let authCreations: number;

  beforeEach(() => {
    refreshToken = vi.fn(async () => {});
    logout = vi.fn();
    authCreations = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([auth401Interceptor])),
        provideHttpClientTesting(),
        { provide: OAuthService, useValue: { refreshToken, getAccessToken: () => 'fresh' } },
        {
          provide: AuthService,
          useFactory: () => {
            authCreations += 1;
            return { logout };
          },
        },
        { provide: Router, useValue: { navigate: vi.fn() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  function rejectUnauthorized(): void {
    http.expectOne(url).flush('no', { status: 401, statusText: 'Unauthorized' });
  }

  it('refresca y reenvía con el token nuevo sin cerrar sesión', async () => {
    const result = firstValueFrom(TestBed.inject(HttpClient).get<string[]>(url));
    rejectUnauthorized();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const retry = http.expectOne(url);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer fresh');
    retry.flush([]);

    await expect(result).resolves.toEqual([]);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(logout).not.toHaveBeenCalled();
  });

  it('no instancia AuthService en peticiones ajenas al API (discovery OIDC en SSR)', async () => {
    const discovery = 'https://issuer.example.com/.well-known/openid-configuration';
    const result = firstValueFrom(TestBed.inject(HttpClient).get(discovery));
    http.expectOne(discovery).flush('no', { status: 401, statusText: 'Unauthorized' });

    await expect(result).rejects.toBeDefined();
    expect(authCreations).toBe(0);
    expect(refreshToken).not.toHaveBeenCalled();
  });

  it('cierra sesión cuando el refresh falla', async () => {
    refreshToken.mockRejectedValueOnce(new Error('sin refresh token'));
    const result = firstValueFrom(TestBed.inject(HttpClient).get<string[]>(url));
    rejectUnauthorized();

    await expect(result).rejects.toBeDefined();
    expect(logout).toHaveBeenCalledTimes(1);
    http.verify();
  });
});
