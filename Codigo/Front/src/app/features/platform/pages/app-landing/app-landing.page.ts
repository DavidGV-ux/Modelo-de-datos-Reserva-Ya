import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../../../core/auth/auth.service';
import { USER_ROLES } from '../../../../core/auth/roles';
import { DashboardService } from '../../../dashboard/services/dashboard.service';

@Component({
  selector: 'app-app-landing',
  imports: [
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatSnackBarModule,
    TranslatePipe,
  ],
  template: `
    <section class="home">
      <header class="home__head">
        <h1>{{ 'home.greeting' | translate }}</h1>
        <p>{{ 'home.subtitle' | translate }}</p>
      </header>

      <div class="home__grid">
        <a mat-card class="home__action" routerLink="/crear-negocio">
          <mat-icon>add_business</mat-icon>
          <h2>{{ 'home.create_business' | translate }}</h2>
          <p>{{ 'home.create_business_text' | translate }}</p>
        </a>

        <a mat-card class="home__action" [routerLink]="dashboardRoute()">
          <mat-icon>dashboard</mat-icon>
          <h2>{{ 'home.go_dashboard' | translate }}</h2>
          <p>{{ 'home.go_dashboard_text' | translate }}</p>
        </a>

        <a mat-card class="home__action" routerLink="/">
          <mat-icon>storefront</mat-icon>
          <h2>{{ 'home.explore' | translate }}</h2>
          <p>{{ 'home.explore_text' | translate }}</p>
        </a>

        <a
          mat-card
          class="home__action"
          href="https://wa.me/573123054870"
          target="_blank"
          rel="noopener noreferrer"
        >
          <mat-icon>chat</mat-icon>
          <h2>{{ 'home.whatsapp' | translate }}</h2>
          <p>{{ 'home.whatsapp_text' | translate }}</p>
        </a>
      </div>

      <h2 class="home__section">{{ 'home.tips_title' | translate }}</h2>
      <div class="home__tips">
        @for (tip of tips; track tip.titleKey) {
          <details class="home__tip">
            <summary>
              <mat-icon>{{ tip.icon }}</mat-icon>
              <span>{{ tip.titleKey | translate }}</span>
            </summary>
            <p>{{ tip.textKey | translate }}</p>
          </details>
        }
      </div>
    </section>
  `,
  styles: `
    .home__head {
      margin-bottom: 24px;
    }

    .home__head h1 {
      margin: 0 0 8px;
      font-size: 28px;
    }

    .home__head p {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }

    .home__grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 16px;
    }

    .home__action {
      display: block;
      padding: 20px;
      color: inherit;
      text-decoration: none;
      border-radius: var(--ry-radius-lg);
      box-shadow: var(--ry-shadow-soft);
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }

    .home__action:hover {
      transform: translateY(-3px);
      box-shadow: 0 22px 48px -28px color-mix(in srgb, var(--mat-sys-primary) 70%, transparent);
    }

    .home__action mat-icon {
      color: var(--mat-sys-primary);
      background: var(--mat-sys-primary-container);
      border-radius: 14px;
      padding: 6px;
      box-sizing: content-box;
      font-size: 32px;
      width: 32px;
      height: 32px;
    }

    .home__action h2 {
      margin: 12px 0 6px;
      font-size: 17px;
    }

    .home__action p {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font-size: 14px;
      line-height: 1.5;
    }

    .home__section {
      margin: 32px 0 16px;
      font-size: 22px;
    }

    .home__tips {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 12px;
    }

    .home__tip {
      background: var(--mat-sys-surface);
      border: 1px solid var(--mat-sys-outline-variant);
      border-left: 3px solid var(--mat-sys-primary);
      border-radius: var(--mat-sys-corner-medium);
      padding: 12px 16px;
    }

    .home__tip summary {
      display: flex;
      align-items: center;
      gap: 10px;
      cursor: pointer;
      font-weight: 600;
      list-style: none;
    }

    .home__tip summary::-webkit-details-marker {
      display: none;
    }

    .home__tip summary mat-icon {
      color: var(--mat-sys-primary);
    }

    .home__tip p {
      margin: 12px 0 4px;
      color: var(--mat-sys-on-surface-variant);
      line-height: 1.5;
    }

    @media (max-width: 600px) {
      .home__head h1 {
        font-size: 24px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppLandingPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dashboard = inject(DashboardService);
  private readonly snackbar = inject(MatSnackBar);
  private readonly translate = inject(TranslateService);

  ngOnInit(): void {
    const token = this.route.snapshot.queryParamMap.get('tenantAction');
    const tenantId = this.route.snapshot.queryParamMap.get('tenantId');
    if (!token || !tenantId) return;

    this.dashboard.confirmTenantLifecycle(tenantId, token).subscribe({
      next: () => this.finishConfirmation('dashboard.lifecycle_sent'),
      error: () => this.finishConfirmation('dashboard.lifecycle_error'),
    });
  }

  private finishConfirmation(messageKey: string): void {
    this.snackbar.open(this.translate.instant(messageKey), undefined, { duration: 5000 });
    void this.router.navigate(['/app'], { replaceUrl: true });
  }

  protected readonly dashboardRoute = computed(() => {
    if (this.auth.hasRole(USER_ROLES.ADMIN)) return '/app/admin';
    if (this.auth.hasRole(USER_ROLES.OWNER)) return '/app/owner';
    if (this.auth.hasRole(USER_ROLES.PROFESSIONAL)) return '/app/professional';
    return '/app/client';
  });

  protected readonly tips: Array<{ icon: string; titleKey: string; textKey: string }> = [
    { icon: 'language', titleKey: 'home.tip_website_title', textKey: 'home.tip_website_text' },
    { icon: 'chat', titleKey: 'home.tip_whatsapp_title', textKey: 'home.tip_whatsapp_text' },
    { icon: 'event_available', titleKey: 'home.tip_booking_title', textKey: 'home.tip_booking_text' },
    {
      icon: 'notifications_active',
      titleKey: 'home.tip_reminders_title',
      textKey: 'home.tip_reminders_text',
    },
  ];
}
