import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatTableModule } from '@angular/material/table';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  AdminTenantRow,
  DashboardService,
  SettlementRow,
} from '../../../dashboard/services/dashboard.service';
import { PaymentPeriod, periodRange } from '../../../../shared/utils/period-range';

@Component({
  selector: 'app-admin-tenants',
  imports: [
    MatCardModule,
    MatTableModule,
    MatIconModule,
    MatButtonModule,
    MatChipsModule,
    RouterLink,
    TranslatePipe,
  ],
  template: `
    <div class="tenants">
      <div class="tenants__head">
        <h1>{{ 'dashboard.admin_tenants' | translate }}</h1>
        <button mat-flat-button>
          <mat-icon>add</mat-icon>
          {{ 'dashboard.add_tenant' | translate }}
        </button>
      </div>

      <mat-card class="tenants__panel">
        <table mat-table [dataSource]="rows()" class="tenants__table">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.tenant' | translate }}</th>
            <td mat-cell *matCellDef="let t">
              <a class="tenants__link" [routerLink]="['/app/admin/tenants', t.tenantId]">
                <strong>{{ t.name }}</strong>
              </a>
              <span class="tenants__slug">/{{ t.slug }}</span>
            </td>
          </ng-container>
          <ng-container matColumnDef="bank">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.bank_title' | translate }}</th>
            <td mat-cell *matCellDef="let t">
              @if (t.bankName) {
                <strong>{{ t.bankName }}</strong>
                <span class="tenants__slug">{{ t.bankAccount || ('—' | translate) }}</span>
              } @else {
                <span class="tenants__muted">—</span>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="plan">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.plan' | translate }}</th>
            <td mat-cell *matCellDef="let t">{{ t.plan }}</td>
          </ng-container>
          <ng-container matColumnDef="commission">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.commission' | translate }}</th>
            <td mat-cell *matCellDef="let t">{{ t.commission }}%</td>
          </ng-container>
          <ng-container matColumnDef="country">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.country' | translate }}</th>
            <td mat-cell *matCellDef="let t">{{ t.country }}</td>
          </ng-container>
          <ng-container matColumnDef="status">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.status' | translate }}</th>
            <td mat-cell *matCellDef="let t">
              <mat-chip [class]="t.status === 'active' ? 'tenants__chip--active' : 'tenants__chip--suspended'" highlighted>
                {{ t.status }}
              </mat-chip>
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="cols"></tr>
          <tr mat-row *matRowDef="let row; columns: cols;"></tr>
        </table>
      </mat-card>

      <div class="tenants__head tenants__head--section">
        <div>
          <h2>{{ 'dashboard.settlements_title' | translate }}</h2>
          <p>{{ 'dashboard.settlements_subtitle' | translate }}</p>
        </div>
        <button mat-flat-button color="primary" type="button" [disabled]="downloading()" (click)="downloadCsv()">
          <mat-icon>download</mat-icon>
          {{ 'dashboard.settlements_download' | translate }}
        </button>
      </div>

      <div class="tenants__filters">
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

      <mat-card class="tenants__panel">
        <table mat-table [dataSource]="settlements()" class="tenants__table">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.tenant' | translate }}</th>
            <td mat-cell *matCellDef="let s">
              <a class="tenants__link" [routerLink]="['/app/admin/tenants', s.tenantId]">
                <strong>{{ s.name }}</strong>
              </a>
            </td>
          </ng-container>
          <ng-container matColumnDef="completed">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.settlement_completed' | translate }}</th>
            <td mat-cell *matCellDef="let s">{{ s.completedAppointments }}</td>
          </ng-container>
          <ng-container matColumnDef="approved">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.settlement_transactions' | translate }}</th>
            <td mat-cell *matCellDef="let s">{{ s.approvedTransactions }}</td>
          </ng-container>
          <ng-container matColumnDef="income">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.settlement_income' | translate }}</th>
            <td mat-cell *matCellDef="let s">{{ s.income }} {{ s.currency }}</td>
          </ng-container>
          <ng-container matColumnDef="net">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.settlement_net' | translate }}</th>
            <td mat-cell *matCellDef="let s">{{ s.net }} {{ s.currency }}</td>
          </ng-container>
          <ng-container matColumnDef="reasons">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.settlement_reasons' | translate }}</th>
            <td mat-cell *matCellDef="let s">
              @for (reason of s.reasons; track reason) {
                <mat-chip class="tenants__chip--reason">{{ 'dashboard.settlement_reason_' + reason | translate }}</mat-chip>
              } @empty {
                <span class="tenants__muted">{{ 'dashboard.settlement_none' | translate }}</span>
              }
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="settlementCols"></tr>
          <tr mat-row *matRowDef="let row; columns: settlementCols;"></tr>
        </table>
      </mat-card>
    </div>
  `,
  styles: `
    .tenants {
      max-width: 1160px;
      margin: 0 auto;
      padding: 32px 20px;
    }

    .tenants__head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 20px;

      h1,
      h2 {
        margin: 0;
        letter-spacing: -0.02em;
      }

      p {
        margin: 4px 0 0;
        color: var(--mat-sys-on-surface-variant);
      }
    }

    .tenants__head--section {
      margin-top: 32px;
    }

    .tenants__filters {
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

    .tenants__panel {
      padding: 16px;
      overflow-x: auto;
    }

    .tenants__table {
      width: 100%;
    }

    .tenants__link {
      color: inherit;
      text-decoration: none;

      &:hover strong {
        text-decoration: underline;
      }
    }

    .tenants__slug {
      display: block;
      font-weight: 400;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }

    .tenants__chip--active {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }

    .tenants__chip--suspended {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }

    .tenants__chip--reason {
      margin: 2px 4px 2px 0;
    }

    .tenants__muted {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminTenantsPage implements OnInit {
  private readonly dashboard = inject(DashboardService);
  private readonly translate = inject(TranslateService);
  protected readonly cols = ['name', 'bank', 'plan', 'commission', 'country', 'status'];
  protected readonly settlementCols = ['name', 'completed', 'approved', 'income', 'net', 'reasons'];
  protected readonly periods: PaymentPeriod[] = ['day', 'week', 'month', 'year'];

  private readonly periodSignal = signal<PaymentPeriod>('month');
  private readonly dateSignal = signal(new Date().toISOString().slice(0, 10));
  private readonly rowsSignal = signal<AdminTenantRow[]>([]);
  private readonly settlementsSignal = signal<SettlementRow[]>([]);

  protected readonly period = this.periodSignal.asReadonly();
  protected readonly filterDate = this.dateSignal.asReadonly();
  protected readonly rows = this.rowsSignal.asReadonly();
  protected readonly settlements = this.settlementsSignal.asReadonly();
  protected readonly downloading = signal(false);

  ngOnInit(): void {
    this.dashboard.adminTenants().subscribe((rows) => this.rowsSignal.set(rows));
    this.loadSettlements();
  }

  protected onPeriodChange(event: Event): void {
    this.periodSignal.set((event.target as HTMLSelectElement).value as PaymentPeriod);
    this.loadSettlements();
  }

  protected onDateChange(event: Event): void {
    this.dateSignal.set((event.target as HTMLInputElement).value);
    this.loadSettlements();
  }

  private range(): { from: string; to: string } {
    return periodRange(this.periodSignal(), this.dateSignal());
  }

  private loadSettlements(): void {
    const { from, to } = this.range();
    this.dashboard.adminSettlements(from, to).subscribe((rows) => this.settlementsSignal.set(rows));
  }

  protected downloadCsv(): void {
    if (this.downloading()) return;
    this.downloading.set(true);
    const { from, to } = this.range();
    this.dashboard.downloadSettlementsCsv(from, to).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'reserwaya-liquidaciones.csv';
        link.click();
        URL.revokeObjectURL(url);
        this.downloading.set(false);
      },
      error: async () => {
        this.downloading.set(false);
        const { default: Swal } = await import('sweetalert2');
        await Swal.fire({
          icon: 'error',
          title: this.translate.instant('dashboard.settlements_download_error'),
          confirmButtonText: this.translate.instant('common.close'),
          customClass: { popup: 'ry-swal' },
        });
      },
    });
  }
}
