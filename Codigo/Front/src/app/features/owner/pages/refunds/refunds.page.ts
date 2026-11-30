import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { MatCardModule } from '@angular/material/card';
import { MatTableModule } from '@angular/material/table';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { of, switchMap } from 'rxjs';
import { DashboardService, RefundCase, RefundEvidence } from '../../../dashboard/services/dashboard.service';
import { MoneyPipe } from '../../../../shared/pipes/money.pipe';

@Component({
  selector: 'app-owner-refunds',
  imports: [
    MatCardModule,
    MatTableModule,
    MatIconModule,
    MatButtonModule,
    MatSnackBarModule,
    TranslatePipe,
    MoneyPipe,
  ],
  template: `
    <div class="refunds">
      <div class="refunds__head">
        <h1>{{ 'refunds.owner_title' | translate }}</h1>
        <p>{{ 'refunds.owner_subtitle' | translate }}</p>
      </div>

      <mat-card class="refunds__panel">
        @if (rows().length === 0) {
          <p class="refunds__empty">{{ 'refunds.empty' | translate }}</p>
        } @else {
          <table mat-table [dataSource]="rows()" class="refunds__table">
            <ng-container matColumnDef="category">
              <th mat-header-cell *matHeaderCellDef>{{ 'refunds.category' | translate }}</th>
              <td mat-cell *matCellDef="let c">{{ 'refunds.category_' + c.category | translate }}</td>
            </ng-container>
            <ng-container matColumnDef="client">
              <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.client' | translate }}</th>
              <td mat-cell *matCellDef="let c">{{ c.client.name }}</td>
            </ng-container>
            <ng-container matColumnDef="service">
              <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.service' | translate }}</th>
              <td mat-cell *matCellDef="let c">{{ c.serviceName }}</td>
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
            <ng-container matColumnDef="bank">
              <th mat-header-cell *matHeaderCellDef>{{ 'refunds.bank_title' | translate }}</th>
              <td mat-cell *matCellDef="let c">
                @if (c.bankAccountLast4) { •••• {{ c.bankAccountLast4 }} } @else { — }
              </td>
            </ng-container>
            <ng-container matColumnDef="actions">
              <th mat-header-cell *matHeaderCellDef></th>
              <td mat-cell *matCellDef="let c">
                @if (c.status === 'pending') {
                  <button mat-stroked-button (click)="select(c)">{{ 'refunds.respond' | translate }}</button>
                }
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="cols"></tr>
            <tr mat-row *matRowDef="let row; columns: cols;"></tr>
          </table>
        }
      </mat-card>

      @if (selected(); as current) {
        <mat-card class="refunds__detail">
          <h2>{{ 'refunds.detail_title' | translate }}</h2>
          @if (current.clientMessage) {
            <p><b>{{ 'refunds.message' | translate }}:</b> {{ current.clientMessage }}</p>
          }
          @if (current.ownerResponse) {
            <p><b>{{ 'refunds.owner_response' | translate }}:</b> {{ current.ownerResponse }}</p>
          }
          <div class="refunds__evidence">
            @for (file of current.evidence; track file.dataUrl) {
              <a [href]="url(file)" [download]="file.name" target="_blank" rel="noopener">
                <mat-icon>attachment</mat-icon> {{ file.name }} · {{ file.uploadedBy }}
              </a>
            } @empty {
              <span>{{ 'refunds.no_evidence' | translate }}</span>
            }
          </div>
          <label>
            <span>{{ 'refunds.owner_response' | translate }}</span>
            <textarea rows="4" maxlength="2000" [value]="response()" (input)="response.set(value($event))"></textarea>
          </label>
          <label>
            <span>{{ 'refunds.evidence' | translate }}</span>
            <input type="file" multiple accept="application/pdf,image/png,image/jpeg" (change)="onEvidence($event)" />
          </label>
          <div class="refunds__actions">
            <button mat-flat-button color="primary" (click)="sendResponse(current)">{{ 'refunds.send_response' | translate }}</button>
            <button mat-button (click)="select(null)">{{ 'common.cancel' | translate }}</button>
          </div>
        </mat-card>
      }
    </div>
  `,
  styles: `
    .refunds { max-width: 1160px; margin: 0 auto; padding: 32px 20px; }
    .refunds__head h1 { margin: 0 0 4px; letter-spacing: -0.02em; }
    .refunds__head p { margin: 0 0 20px; color: var(--mat-sys-on-surface-variant); }
    .refunds__panel, .refunds__detail { padding: 16px; overflow-x: auto; }
    .refunds__detail { margin-top: 16px; display: flex; flex-direction: column; gap: 10px; }
    .refunds__table { width: 100%; }
    .refunds__empty { color: var(--mat-sys-on-surface-variant); }
    .refunds__detail label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--mat-sys-on-surface-variant); }
    .refunds__detail textarea { padding: 8px; border: 1px solid var(--mat-sys-outline-variant); border-radius: 8px; font: inherit; }
    .refunds__evidence { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
    .refunds__evidence a { display: inline-flex; align-items: center; gap: 4px; color: var(--mat-sys-primary); }
    .refunds__actions { display: flex; gap: 8px; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OwnerRefundsPage implements OnInit {
  private readonly dashboard = inject(DashboardService);
  private readonly snackbar = inject(MatSnackBar);
  private readonly translate = inject(TranslateService);
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly cols = ['category', 'client', 'service', 'when', 'amount', 'status', 'bank', 'actions'];
  private readonly rowsSignal = signal<RefundCase[]>([]);
  protected readonly rows = this.rowsSignal.asReadonly();
  protected readonly selected = signal<RefundCase | null>(null);
  protected readonly response = signal('');
  protected readonly evidence = signal<File[]>([]);

  ngOnInit(): void {
    this.load();
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  protected url(file: RefundEvidence): SafeUrl {
    return this.sanitizer.bypassSecurityTrustUrl(file.dataUrl);
  }

  protected select(item: RefundCase | null): void {
    this.selected.set(item);
    this.response.set('');
    this.evidence.set([]);
  }

  protected onEvidence(event: Event): void {
    this.evidence.set(Array.from((event.target as HTMLInputElement).files ?? []).slice(0, 5));
  }

  protected sendResponse(item: RefundCase): void {
    const message = this.response().trim();
    if (!message) return;
    const files = this.evidence();
    Promise.all(files.map(readFile)).then((evidence) =>
      this.dashboard
        .ownerRefundResponse(item.tenantId, item.id, { message, evidence })
        .subscribe({
          next: () => {
            this.select(null);
            this.load();
            this.snackbar.open(this.translate.instant('refunds.sent_ok'), 'OK', { panelClass: 'app-ok' });
          },
          error: () => this.snackbar.open(this.translate.instant('refunds.sent_error'), 'OK', { panelClass: 'app-error' }),
        }),
    );
  }

  protected dateTime(iso: string): string {
    return new Intl.DateTimeFormat(this.translate.getCurrentLang() === 'en' ? 'en-US' : 'es-CO', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    }).format(new Date(iso));
  }

  private load(): void {
    const stored = this.dashboard.storedActiveTenant();
    const source = stored
      ? this.dashboard.ownerRefundCases(stored)
      : this.dashboard.ownerTenants().pipe(
          switchMap((tenants) =>
            tenants[0] ? this.dashboard.ownerRefundCases(tenants[0].tenantId) : of([] as RefundCase[]),
          ),
        );
    source.subscribe({
      next: (rows) => this.rowsSignal.set(rows),
      error: () => this.rowsSignal.set([]),
    });
  }
}

function readFile(file: File): Promise<{ name: string; contentType: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, contentType: file.type, dataUrl: String(reader.result) });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
