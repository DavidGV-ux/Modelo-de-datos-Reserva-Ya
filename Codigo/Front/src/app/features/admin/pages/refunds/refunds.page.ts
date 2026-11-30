import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { MatCardModule } from '@angular/material/card';
import { MatTableModule } from '@angular/material/table';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { DashboardService, RefundCase, RefundEvidence } from '../../../dashboard/services/dashboard.service';
import { MoneyPipe } from '../../../../shared/pipes/money.pipe';

@Component({
  selector: 'app-admin-refunds',
  imports: [
    MatCardModule,
    MatTableModule,
    MatIconModule,
    MatButtonModule,
    MatSnackBarModule,
    RouterLink,
    TranslatePipe,
    MoneyPipe,
  ],
  template: `
    <div class="admin-refunds">
      <a class="admin-refunds__back" routerLink="/app/admin">
        <mat-icon>arrow_back</mat-icon> {{ 'dashboard.admin_tx_back' | translate }}
      </a>
      <div class="admin-refunds__head">
        <h1>{{ 'refunds.admin_title' | translate }}</h1>
        <p>{{ 'refunds.admin_subtitle' | translate }}</p>
      </div>

      <mat-card class="admin-refunds__panel">
        @if (rows().length === 0) {
          <p class="admin-refunds__empty">{{ 'refunds.empty' | translate }}</p>
        } @else {
          <table mat-table [dataSource]="rows()" class="admin-refunds__table">
            <ng-container matColumnDef="category">
              <th mat-header-cell *matHeaderCellDef>{{ 'refunds.category' | translate }}</th>
              <td mat-cell *matCellDef="let c">{{ 'refunds.category_' + c.category | translate }}</td>
            </ng-container>
            <ng-container matColumnDef="client">
              <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.client' | translate }}</th>
              <td mat-cell *matCellDef="let c">{{ c.client.name }}</td>
            </ng-container>
            <ng-container matColumnDef="when">
              <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.date' | translate }}</th>
              <td mat-cell *matCellDef="let c">{{ dateTime(c.startTime) }}</td>
            </ng-container>
            <ng-container matColumnDef="amount">
              <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.amount' | translate }}</th>
              <td mat-cell *matCellDef="let c">{{ c.amount | appMoney: c.currency }}</td>
            </ng-container>
            <ng-container matColumnDef="status">
              <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.status' | translate }}</th>
              <td mat-cell *matCellDef="let c">{{ 'refunds.status_' + c.status | translate }}</td>
            </ng-container>
            <ng-container matColumnDef="actions">
              <th mat-header-cell *matHeaderCellDef></th>
              <td mat-cell *matCellDef="let c">
                <button mat-stroked-button (click)="open(c)">{{ 'refunds.review' | translate }}</button>
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="cols"></tr>
            <tr mat-row *matRowDef="let row; columns: cols;"></tr>
          </table>
        }
      </mat-card>

      @if (selected(); as current) {
        <mat-card class="admin-refunds__detail">
          <h2>{{ 'refunds.detail_title' | translate }}</h2>
          @if (current.bank) {
            <p><b>{{ 'refunds.bank_title' | translate }}:</b> {{ current.bank.bankName }} · {{ current.bank.accountNumber }}</p>
          }
          @if (current.clientMessage) {
            <p><b>{{ 'refunds.message' | translate }}:</b> {{ current.clientMessage }}</p>
          }
          @if (current.ownerResponse) {
            <p><b>{{ 'refunds.owner_response' | translate }}:</b> {{ current.ownerResponse }}</p>
          }
          <div class="admin-refunds__evidence">
            @for (file of current.evidence; track file.dataUrl) {
              <a [href]="url(file)" [download]="file.name" target="_blank" rel="noopener">
                <mat-icon>attachment</mat-icon> {{ file.name }}
              </a>
            } @empty {
              <span>{{ 'refunds.no_evidence' | translate }}</span>
            }
          </div>
          <label>
            <span>{{ 'refunds.admin_note' | translate }}</span>
            <textarea rows="3" maxlength="1000" [value]="note()" (input)="note.set(value($event))"></textarea>
          </label>
          @if (current.status === 'pending' && current.category === 'study') {
            <div class="admin-refunds__actions">
              <button mat-flat-button color="primary" (click)="decide(current, true)">{{ 'refunds.approve' | translate }}</button>
              <button mat-stroked-button color="warn" (click)="decide(current, false)">{{ 'refunds.reject' | translate }}</button>
            </div>
          }
          <button mat-button (click)="selected.set(null)">{{ 'common.cancel' | translate }}</button>
        </mat-card>
      }
    </div>
  `,
  styles: `
    .admin-refunds { max-width: 1160px; margin: 0 auto; padding: 32px 20px; }
    .admin-refunds__back { display: inline-flex; align-items: center; gap: 4px; color: var(--mat-sys-primary); text-decoration: none; font-size: 13px; }
    .admin-refunds__head { margin: 12px 0 20px; }
    .admin-refunds__head h1 { margin: 0; letter-spacing: -0.02em; }
    .admin-refunds__head p { margin: 4px 0 0; color: var(--mat-sys-on-surface-variant); }
    .admin-refunds__panel, .admin-refunds__detail { padding: 16px; overflow-x: auto; }
    .admin-refunds__detail { margin-top: 16px; display: flex; flex-direction: column; gap: 10px; }
    .admin-refunds__table { width: 100%; }
    .admin-refunds__empty { color: var(--mat-sys-on-surface-variant); }
    .admin-refunds__evidence { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
    .admin-refunds__evidence a { display: inline-flex; align-items: center; gap: 4px; color: var(--mat-sys-primary); }
    .admin-refunds__detail label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--mat-sys-on-surface-variant); }
    .admin-refunds__detail textarea { padding: 8px; border: 1px solid var(--mat-sys-outline-variant); border-radius: 8px; font: inherit; }
    .admin-refunds__actions { display: flex; gap: 8px; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminRefundsPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly dashboard = inject(DashboardService);
  private readonly snackbar = inject(MatSnackBar);
  private readonly translate = inject(TranslateService);
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly cols = ['category', 'client', 'when', 'amount', 'status', 'actions'];
  private readonly tenantId = this.route.snapshot.paramMap.get('tenantId') ?? '';
  private readonly rowsSignal = signal<RefundCase[]>([]);
  protected readonly rows = this.rowsSignal.asReadonly();
  protected readonly selected = signal<RefundCase | null>(null);
  protected readonly note = signal('');

  ngOnInit(): void {
    this.load();
  }

  protected value(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }

  protected url(file: RefundEvidence): SafeUrl {
    return this.sanitizer.bypassSecurityTrustUrl(file.dataUrl);
  }

  protected open(item: RefundCase): void {
    this.note.set('');
    this.dashboard.adminRefundCase(this.tenantId, item.id).subscribe({
      next: (detail) => this.selected.set(detail),
      error: () => this.selected.set(item),
    });
  }

  protected decide(item: RefundCase, approve: boolean): void {
    this.dashboard.adminRefundDecision(this.tenantId, item.id, approve, this.note()).subscribe({
      next: () => {
        this.selected.set(null);
        this.load();
        this.snackbar.open(this.translate.instant('refunds.sent_ok'), 'OK', { panelClass: 'app-ok' });
      },
      error: () => this.snackbar.open(this.translate.instant('refunds.sent_error'), 'OK', { panelClass: 'app-error' }),
    });
  }

  protected dateTime(iso: string): string {
    return new Intl.DateTimeFormat(this.translate.getCurrentLang() === 'en' ? 'en-US' : 'es-CO', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    }).format(new Date(iso));
  }

  private load(): void {
    if (!this.tenantId) return;
    this.dashboard.adminRefundCases(this.tenantId).subscribe({
      next: (rows) => this.rowsSignal.set(rows),
      error: () => this.rowsSignal.set([]),
    });
  }
}
