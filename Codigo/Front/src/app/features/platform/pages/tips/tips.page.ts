import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-tips-page',
  imports: [RouterLink, MatButtonModule, MatCardModule, MatIconModule, TranslatePipe],
  template: `
    <section class="tips">
      <header class="tips__head">
        <h1>{{ 'tips.title' | translate }}</h1>
        <p>{{ 'tips.subtitle' | translate }}</p>
      </header>

      <div class="tips__grid">
        @for (tip of tips; track tip.titleKey) {
          <mat-card class="tips__card">
            <mat-card-header>
              <mat-icon mat-card-avatar>{{ tip.icon }}</mat-icon>
              <mat-card-title>{{ tip.titleKey | translate }}</mat-card-title>
            </mat-card-header>
            <mat-card-content>
              <p>{{ tip.textKey | translate }}</p>
            </mat-card-content>
          </mat-card>
        }
      </div>

      <div class="tips__cta">
        <a mat-flat-button routerLink="/crear-negocio">
          <mat-icon>add_business</mat-icon>
          {{ 'tips.create_business' | translate }}
        </a>
      </div>
    </section>
  `,
  styles: `
    .tips__head {
      margin-bottom: 24px;
    }

    .tips__head h1 {
      margin: 0 0 8px;
      font-size: 28px;
    }

    .tips__head p {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }

    .tips__grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 16px;
    }

    .tips__card p {
      margin: 0;
      line-height: 1.5;
    }

    .tips__cta {
      margin-top: 24px;
    }

    @media (max-width: 600px) {
      .tips__head h1 {
        font-size: 24px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TipsPage {
  protected readonly tips: Array<{ icon: string; titleKey: string; textKey: string }> = [
    {
      icon: 'language',
      titleKey: 'tips.website_title',
      textKey: 'tips.website_text',
    },
    {
      icon: 'chat',
      titleKey: 'tips.whatsapp_title',
      textKey: 'tips.whatsapp_text',
    },
    {
      icon: 'event_available',
      titleKey: 'tips.booking_title',
      textKey: 'tips.booking_text',
    },
    {
      icon: 'notifications_active',
      titleKey: 'tips.reminders_title',
      textKey: 'tips.reminders_text',
    },
    {
      icon: 'groups',
      titleKey: 'tips.team_title',
      textKey: 'tips.team_text',
    },
    {
      icon: 'payments',
      titleKey: 'tips.payments_title',
      textKey: 'tips.payments_text',
    },
  ];
}
