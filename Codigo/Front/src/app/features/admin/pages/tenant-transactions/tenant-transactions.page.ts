import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatTableModule } from '@angular/material/table';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  AdminTenantTransactions,
  DashboardService,
} from '../../../dashboard/services/dashboard.service';
import { LedgerEntry } from '../../../../shared/models/domain.model';
import { MoneyPipe } from '../../../../shared/pipes/money.pipe';
import { PaymentPeriod, periodRange } from '../../../../shared/utils/period-range';

@Component({
  selector: 'app-admin-tenant-transactions',
  imports: [MatCardModule, MatTableModule, MatIconModule, MatButtonModule, RouterLink, TranslatePipe, MoneyPipe],
  template: `
    <div class="tx">
      <a class="tx__back" routerLink="/app/admin">
        <mat-icon>arrow_back</mat-icon>
        {{ 'dashboard.admin_tx_back' | translate }}
      </a>
      <div class="tx__head">
        <h1>{{ 'dashboard.admin_tx_title' | translate: { name: tenant()?.name ?? '' } }}</h1>
        <a mat-stroked-button [routerLink]="['/app/admin/tenants', tenantId, 'refunds']">
          <mat-icon>account_balance_wallet</mat-icon>
          {{ 'refunds.admin_link' | translate }}
        </a>
      </div>

      <div class="tx__filters">
        <label>
          <span>{{ 'owner.pagos.filter_date' | translate }}</span>
          <input type="date" [value]="filterDate()" (change)="onDateChange($event)" />
        </label>
        <label>
          <span>{{ 'owner.pagos.filter_label' | translate }}</span>
          <select [value]="period()" (change)="onPeriodChange($event)">
            @for (option of periods; track option) {
              <option [value]="option">{{ 'owner.pagos.filter_' + option | translate }}</option>
            }
          </select>
        </label>
      </div>

      <mat-card class="tx__panel">
        @if (rows().length === 0) {
          <p class="tx__empty">{{ 'dashboard.admin_tx_empty' | translate }}</p>
        } @else {
          <table mat-table [dataSource]="rows()" class="tx__table">
            <ng-container matColumnDef="date">
              <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.date' | translate }}</th>
              <td mat-cell *matCellDef="let m">{{ dateTime(m.timestamp) }}</td>
            </ng-container>
            <ng-container matColumnDef="ref">
              <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.reference' | translate }}</th>
              <td mat-cell *matCellDef="let m" class="tx__mono">{{ m.paymentReference ?? m.transactionId }}</td>
            </ng-container>
            <ng-container matColumnDef="type">
              <th mat-header-cell *matHeaderCellDef>{{ 'owner.pagos.type' | translate }}</th>
              <td mat-cell *matCellDef="let m">{{ 'owner.pagos.type_' + m.type | translate }}</td>
            </ng-container>
            <ng-container matColumnDef="status">
              <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.admin_tx_status' | translate }}</th>
              <td mat-cell *matCellDef="let m">{{ 'dashboard.admin_tx_status_' + m.status | translate }}</td>
            </ng-container>
            <ng-container matColumnDef="amount">
              <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.amount' | translate }}</th>
              <td
                mat-cell
                *matCellDef="let m"
                [class.tx__credit]="m.direction === 'credit'"
                [class.tx__debit]="m.direction === 'debit'"
              >
                {{ m.direction === 'debit' ? '−' : '+' }} {{ m.amount | appMoney: m.currency }}
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="cols"></tr>
            <tr mat-row *matRowDef="let row; columns: cols;"></tr>
          </table>
        }
      </mat-card>
    </div>
  `,
  styles: `
    .tx {
      max-width: 1160px;
      margin: 0 auto;
      padding: 32px 20px;
    }

    .tx__back {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: var(--mat-sys-primary);
      text-decoration: none;
      font-size: 13px;
    }

    .tx__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 20px;
    }

    .tx__head h1 {
      margin: 12px 0 0;
      letter-spacing: -0.02em;
    }

    .tx__filters {
      display: flex;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 20px;

      label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12px;
        color: var(--mat-sys-on-surface-variant);
      }

      input,
      select {
        min-height: 36px;
        padding: 0 8px;
        border: 1px solid var(--mat-sys-outline-variant);
        border-radius: 8px;
        background: var(--mat-sys-surface);
        color: var(--mat-sys-on-surface);
        font: inherit;
      }
    }

    .tx__panel {
      padding: 16px;
      overflow-x: auto;
    }

    .tx__table {
      width: 100%;
    }

    .tx__empty {
      color: var(--mat-sys-on-surface-variant);
      font-size: 13px;
    }

    .tx__mono {
      font-variant-numeric: tabular-nums;
      font-size: 12px;
    }

    .tx__credit {
      color: var(--mat-sys-primary);
      font-weight: 600;
    }

    .tx__debit {
      color: var(--mat-sys-error);
      font-weight: 600;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminTenantTransactionsPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly dashboard = inject(DashboardService);
  private readonly translate = inject(TranslateService);

  protected readonly cols = ['date', 'ref', 'type', 'status', 'amount'];
  protected readonly periods: PaymentPeriod[] = ['day', 'week', 'month', 'year'];
  protected readonly tenantId = this.route.snapshot.paramMap.get('tenantId') ?? '';

  private readonly periodSignal = signal<PaymentPeriod>('month');
  private readonly dateSignal = signal(new Date().toISOString().slice(0, 10));
  private readonly tenantSignal = signal<{ name: string } | null>(null);
  private readonly rowsSignal = signal<LedgerEntry[]>([]);

  protected readonly period = this.periodSignal.asReadonly();
  protected readonly filterDate = this.dateSignal.asReadonly();
  protected readonly tenant = this.tenantSignal.asReadonly();
  protected readonly rows = this.rowsSignal.asReadonly();

  ngOnInit(): void {
    this.load();
  }

  protected onPeriodChange(event: Event): void {
    this.periodSignal.set((event.target as HTMLSelectElement).value as PaymentPeriod);
    this.load();
  }

  protected onDateChange(event: Event): void {
    this.dateSignal.set((event.target as HTMLInputElement).value);
    this.load();
  }

  private load(): void {
    if (!this.tenantId) return;
    const { from, to } = periodRange(this.periodSignal(), this.dateSignal());
    this.dashboard.adminTenantTransactions(this.tenantId, from, to).subscribe({
      next: (result: AdminTenantTransactions) => {
        this.tenantSignal.set(result.tenant);
        this.rowsSignal.set(result.rows);
      },
      error: () => this.rowsSignal.set([]),
    });
  }

  protected dateTime(iso: string): string {
    return new Intl.DateTimeFormat(this.translate.getCurrentLang() === 'en' ? 'en-US' : 'es-CO', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  }
}
