import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatTableModule } from '@angular/material/table';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { DashboardService, SettlementRow } from '../../../dashboard/services/dashboard.service';

interface TenantRow {
  slug: string;
  name: string;
  country: string;
  plan: string;
  commission: number;
  status: 'active' | 'suspended';
}

@Component({
  selector: 'app-admin-tenants',
  imports: [MatCardModule, MatTableModule, MatIconModule, MatButtonModule, MatChipsModule, TranslatePipe],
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
              <strong>{{ t.name }}</strong>
              <span class="tenants__slug">/{{ t.slug }}</span>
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

      <mat-card class="tenants__panel">
        <table mat-table [dataSource]="settlements()" class="tenants__table">
          <ng-container matColumnDef="name">
            <th mat-header-cell *matHeaderCellDef>{{ 'dashboard.tenant' | translate }}</th>
            <td mat-cell *matCellDef="let s"><strong>{{ s.name }}</strong></td>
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
                <mat-chip class="tenants__chip--reason">{{ reason }}</mat-chip>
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

    .tenants__panel {
      padding: 16px;
      overflow-x: auto;
    }

    .tenants__table {
      width: 100%;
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
  protected readonly cols = ['name', 'plan', 'commission', 'country', 'status'];
  protected readonly settlementCols = ['name', 'completed', 'approved', 'income', 'net', 'reasons'];
  private readonly rowsSignal = signal<TenantRow[]>([]);
  private readonly settlementsSignal = signal<SettlementRow[]>([]);
  protected readonly rows = this.rowsSignal.asReadonly();
  protected readonly settlements = this.settlementsSignal.asReadonly();
  protected readonly downloading = signal(false);

  ngOnInit(): void {
    this.dashboard.adminTenants().subscribe((rows) => this.rowsSignal.set(rows));
    this.dashboard.adminSettlements().subscribe((rows) => this.settlementsSignal.set(rows));
  }

  protected downloadCsv(): void {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.dashboard.downloadSettlementsCsv().subscribe({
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
