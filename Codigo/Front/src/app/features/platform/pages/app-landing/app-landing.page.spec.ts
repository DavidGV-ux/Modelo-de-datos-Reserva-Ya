import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../../../../core/auth/auth.service';
import { USER_ROLES } from '../../../../core/auth/roles';
import { of } from 'rxjs';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { AppLandingPage } from './app-landing.page';

describe('AppLandingPage — inicio tras iniciar sesión', () => {
  it('muestra tarjetas de acción y tips interactivos en la página principal', async () => {
    TestBed.configureTestingModule({
      imports: [AppLandingPage],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        {
          provide: AuthService,
          useValue: {
            hasRole: (role: string) => role === USER_ROLES.OWNER,
          },
        },
        {
          provide: DashboardService,
          useValue: {
            confirmTenantLifecycle: () => of({ status: 'archived' }),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AppLandingPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.home__action').length).toBe(4);
    expect(el.querySelectorAll('details.home__tip').length).toBe(4);
    expect((fixture.componentInstance as any).dashboardRoute()).toBe('/app/owner');
  });
});
