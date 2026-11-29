import { afterNextRender, ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { ConsentLevel, CookieConsentService } from '../../../core/consent/cookie-consent.service';

@Component({
  selector: 'app-cookie-consent',
  imports: [RouterLink, MatButtonModule, TranslatePipe],
  template: `
    @if (cookies.state() === null) {
      <aside class="cookie" role="region" [attr.aria-label]="'cookies.banner.title' | translate">
        <div class="cookie__copy">
          <strong>{{ 'cookies.banner.title' | translate }}</strong>
          <p>{{ 'cookies.banner.text' | translate }}</p>
          <a class="cookie__policy" routerLink="/cookies">{{ 'cookies.banner.policy' | translate }}</a>
        </div>
        <div class="cookie__actions">
          <button mat-stroked-button type="button" (click)="accept('necessary')">
            {{ 'cookies.banner.necessary' | translate }}
          </button>
          <button mat-stroked-button type="button" (click)="accept('preferences')">
            {{ 'cookies.banner.preferences' | translate }}
          </button>
          <button mat-stroked-button type="button" (click)="accept('analytics')">
            {{ 'cookies.banner.analytics' | translate }}
          </button>
          <button mat-flat-button type="button" (click)="accept('advertising')">
            {{ 'cookies.banner.all' | translate }}
          </button>
        </div>
      </aside>
    }
  `,
  styles: `
    .cookie {
      position: fixed;
      z-index: 1000;
      left: 50%;
      bottom: 16px;
      transform: translateX(-50%);
      width: min(760px, calc(100% - 32px));
      display: flex;
      align-items: center;
      gap: 20px;
      padding: 18px 20px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--ry-radius-lg);
      background: var(--mat-sys-surface);
      box-shadow: 0 24px 60px -24px color-mix(in srgb, var(--mat-sys-primary) 55%, transparent);
    }

    .cookie__copy {
      flex: 1;
      min-width: 0;
    }

    .cookie__copy strong {
      display: block;
      margin-bottom: 4px;
    }

    .cookie__copy p {
      margin: 0;
      font-size: 14px;
      line-height: 1.5;
      color: var(--mat-sys-on-surface-variant);
    }

    .cookie__policy {
      display: inline-block;
      margin-top: 6px;
      color: var(--mat-sys-primary);
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
    }

    .cookie__policy:hover {
      text-decoration: underline;
    }

    .cookie__actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(120px, 1fr));
      gap: 8px;
      flex: none;
    }

    @media (max-width: 720px) {
      .cookie {
        align-items: stretch;
        flex-direction: column;
        gap: 12px;
        padding: 16px;
      }

      .cookie__actions {
        grid-template-columns: 1fr 1fr;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CookieConsent {
  protected readonly cookies = inject(CookieConsentService);

  constructor() {
    // Lee localStorage después de la hidratación para no divergir del HTML del server.
    afterNextRender(() => this.cookies.load());
  }

  protected accept(level: ConsentLevel): void {
    this.cookies.accept(level);
  }
}
