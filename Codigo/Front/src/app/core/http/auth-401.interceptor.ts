import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { Router } from '@angular/router';
import { OAuthService } from 'angular-oauth2-oidc';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { environment } from '../config/environment';

// Varias peticiones (profile, tenants…) pueden 401 a la vez: comparte un único refresh.
let refreshInFlight: Promise<unknown> | null = null;

export const auth401Interceptor: HttpInterceptorFn = (req, next) => {
  // No inyectar AuthService aquí: su constructor dispara la discovery de OIDC
  // y en SSR esa petición vuelve a pasar por este interceptor (ciclo NG0200).
  const injector = inject(Injector);
  const oauth = inject(OAuthService);
  const router = inject(Router);

  return next(req).pipe(
    catchError((err: unknown) => {
      if (
        !(err instanceof HttpErrorResponse) ||
        err.status !== 401 ||
        !req.url.startsWith(environment.apiBaseUrl)
      ) {
        return throwError(() => err);
      }

      refreshInFlight ??= oauth.refreshToken().finally(() => {
        refreshInFlight = null;
      });
      const refresh = refreshInFlight;

      return from(refresh).pipe(
        switchMap(() => {
          const token = oauth.getAccessToken();
          if (!token) return throwError(() => err);
          return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
        }),
        catchError(() => {
          injector.get(AuthService).logout();
          void router.navigate(['/']);
          return throwError(() => err);
        }),
      );
    }),
  );
};
