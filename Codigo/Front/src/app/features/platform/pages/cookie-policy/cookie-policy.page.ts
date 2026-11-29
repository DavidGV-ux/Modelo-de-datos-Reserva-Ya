import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { CookieConsentService } from '../../../../core/consent/cookie-consent.service';
import { SeoService } from '../../../../core/seo/seo.service';

@Component({
  selector: 'app-cookie-policy-page',
  imports: [RouterLink, MatButtonModule, MatIconModule, TranslatePipe],
  template: `
    <section class="policy">
      <a class="policy__back" routerLink="/">
        <mat-icon>arrow_back</mat-icon>
        {{ 'cookies.back' | translate }}
      </a>

      <header class="policy__head">
        <span class="policy__badge">{{ 'cookies.badge' | translate }}</span>
        <h1>{{ 'cookies.title' | translate }}</h1>
        <p class="policy__meta">{{ 'cookies.updated' | translate }}</p>
      </header>

      <div class="policy__body">
        <p>{{ 'cookies.intro' | translate }}</p>

        @if (cookies.state(); as current) {
          <p class="policy__current">
            {{ 'cookies.current' | translate }}:
            <strong>{{ 'cookies.levels.' + current.level + '.title' | translate }}</strong>
          </p>
        }

        @for (level of levels; track level.key; let i = $index) {
          <article class="policy__level">
            <h2>
              <span class="policy__num">{{ i + 1 }}</span>
              {{ 'cookies.levels.' + level.key + '.title' | translate }}
            </h2>
            <p>{{ 'cookies.levels.' + level.key + '.text' | translate }}</p>
          </article>
        }

        <div class="policy__manage">
          <h2>{{ 'cookies.manage_title' | translate }}</h2>
          <p>{{ 'cookies.manage_text' | translate }}</p>
          <button mat-stroked-button type="button" (click)="cookies.reopen()">
            <mat-icon>tune</mat-icon>
            {{ 'cookies.manage_button' | translate }}
          </button>
        </div>
      </div>
    </section>
  `,
  styles: `
    .policy {
      max-width: 820px;
      margin: 0 auto;
      padding: 40px 20px 96px;
    }

    .policy__back {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--mat-sys-primary);
      text-decoration: none;
      font-weight: 500;
      margin-bottom: 28px;
    }

    .policy__back:hover {
      text-decoration: underline;
    }

    .policy__back mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }

    .policy__head {
      padding: 28px 0 24px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      margin-bottom: 12px;
    }

    .policy__badge {
      display: inline-block;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--mat-sys-on-primary-container);
      background: var(--mat-sys-primary-container);
      margin-bottom: 16px;
    }

    .policy__head h1 {
      font-size: clamp(1.6rem, 4vw, 2.3rem);
      line-height: 1.15;
      letter-spacing: -0.02em;
      margin: 0 0 12px;
    }

    .policy__meta {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font-size: 14px;
    }

    .policy__body p {
      line-height: 1.75;
      color: var(--mat-sys-on-surface);
      margin: 0 0 14px;
    }

    .policy__current {
      display: inline-flex;
      gap: 6px;
      padding: 10px 14px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      margin: 8px 0 24px !important;
    }

    .policy__level {
      margin-top: 28px;
    }

    .policy__level h2,
    .policy__manage h2 {
      display: flex;
      align-items: baseline;
      gap: 12px;
      font-size: 1.35rem;
      letter-spacing: -0.01em;
      margin: 0 0 12px;
    }

    .policy__num {
      flex: none;
      display: inline-grid;
      place-items: center;
      width: 30px;
      height: 30px;
      border-radius: 10px;
      font-size: 14px;
      font-weight: 700;
      color: var(--mat-sys-primary);
      background: var(--mat-sys-primary-container);
    }

    .policy__manage {
      margin-top: 40px;
      padding: 24px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--ry-radius-lg);
      background: var(--mat-sys-surface-container-low);
    }

    @media (max-width: 640px) {
      .policy {
        padding: 24px 16px 72px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CookiePolicyPage {
  protected readonly cookies = inject(CookieConsentService);
  protected readonly levels = [
    { key: 'necessary' },
    { key: 'preferences' },
    { key: 'analytics' },
    { key: 'advertising' },
  ];

  constructor() {
    inject(SeoService).setPageMeta({
      title: 'Política de Cookies · ReservaYa',
      description: 'Conoce qué guarda ReservaYa en tu navegador y elige el nivel de consentimiento que prefieres.',
      type: 'website',
    });
  }
}
