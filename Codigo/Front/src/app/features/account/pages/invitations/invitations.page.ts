import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import {
  PlatformService,
  ProfessionalInvitation,
} from '../../../platform/services/platform.service';

@Component({
  selector: 'app-invitations-page',
  imports: [RouterLink, MatButtonModule, MatCardModule, TranslatePipe],
  template: `
    <div class="inbox">
      <header class="inbox__header">
        <a routerLink="/app" class="inbox__brand">
          <span class="inbox__mark">R</span>
          <strong>ReservaYa</strong>
        </a>
        <a mat-stroked-button routerLink="/app">{{ 'account.back' | translate }}</a>
      </header>
      <main class="inbox__main">
        <h1>{{ 'inbox.title' | translate }}</h1>
        <p class="inbox__hint">{{ 'inbox.hint' | translate }}</p>
        @if (items().length === 0) {
          <mat-card><p>{{ 'inbox.empty' | translate }}</p></mat-card>
        }
        @for (invitation of items(); track invitation.id) {
          <mat-card class="inbox__card">
            <h2>{{ invitation.businessName }}</h2>
            <p>{{ 'inbox.from' | translate }}: {{ invitation.name }} — {{ invitation.email }}</p>
            @if (invitation.status === 'pending') {
              <div class="inbox__actions">
                <button mat-flat-button (click)="respond(invitation, true)">
                  {{ 'inbox.accept' | translate }}
                </button>
                <button mat-stroked-button (click)="respond(invitation, false)">
                  {{ 'inbox.reject' | translate }}
                </button>
              </div>
            } @else {
              <p class="inbox__status">{{ ('inbox.' + invitation.status) | translate }}</p>
            }
          </mat-card>
        }
      </main>
    </div>
  `,
  styles: `
    .inbox { min-height: 100vh; background: var(--mat-sys-surface-container-low); }
    .inbox__header {
      display: flex; align-items: center; justify-content: space-between;
      gap: 16px; padding: 12px 24px; background: var(--mat-sys-surface);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .inbox__brand { display: flex; align-items: center; gap: 8px; color: inherit; text-decoration: none; }
    .inbox__mark {
      display: grid; place-items: center; width: 32px; height: 32px;
      border-radius: 10px; background: var(--mat-sys-primary); color: var(--mat-sys-on-primary);
    }
    .inbox__main { max-width: 760px; margin: 0 auto; padding: 32px 16px 64px; display: grid; gap: 16px; }
    .inbox__hint, .inbox__status { color: var(--mat-sys-on-surface-variant); }
    .inbox__card h2 { margin: 0 0 8px; font-size: 18px; }
    .inbox__actions { display: flex; gap: 12px; flex-wrap: wrap; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvitationsPage implements OnInit {
  private readonly platform = inject(PlatformService);
  private readonly dashboard = inject(DashboardService);
  private readonly translate = inject(TranslateService);

  protected readonly items = signal<ProfessionalInvitation[]>([]);

  async ngOnInit(): Promise<void> {
    this.items.set(await firstValueFrom(this.platform.invitations()));
  }

  protected async respond(invitation: ProfessionalInvitation, accept: boolean): Promise<void> {
    const result = await firstValueFrom(this.platform.respondInvitation(invitation.id, accept));
    this.items.update((list) =>
      list.map((item) =>
        item.id === invitation.id
          ? { ...item, status: result.status as ProfessionalInvitation['status'] }
          : item,
      ),
    );
    this.dashboard.invalidateTenants();
    const { default: Swal } = await import('sweetalert2');
    await Swal.fire({
      icon: 'success',
      title: this.translate.instant(accept ? 'inbox.accepted' : 'inbox.rejected'),
      confirmButtonText: this.translate.instant('common.close'),
      customClass: { popup: 'ry-swal' },
    });
  }
}
