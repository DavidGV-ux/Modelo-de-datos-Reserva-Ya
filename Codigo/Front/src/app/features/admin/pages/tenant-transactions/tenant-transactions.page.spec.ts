import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { AdminTenantTransactionsPage } from './tenant-transactions.page';

describe('AdminTenantTransactionsPage — transacciones por negocio', () => {
  const adminTenantTransactions = vi.fn(() =>
    of({
      tenant: { name: 'Cafe Cloud' },
      rows: [
        {
          id: 'm1',
          tenantId: 't1',
          transactionId: 'tx1',
          type: 'payment_approved',
          account: 'tenant_balance',
          direction: 'credit',
          amount: 1000,
          currency: 'COP',
          status: 'posted',
          timestamp: '2026-11-05T12:00:00.000Z',
        },
      ],
    }),
  );

  beforeEach(() => {
    adminTenantTransactions.mockClear();
    TestBed.configureTestingModule({
      imports: [AdminTenantTransactionsPage],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => 't1' } } },
        },
        { provide: DashboardService, useValue: { adminTenantTransactions } },
      ],
    });
  });

  it('carga el negocio de la ruta con el rango del periodo', () => {
    const fixture = TestBed.createComponent(AdminTenantTransactionsPage);
    fixture.detectChanges();
    const page = fixture.componentInstance as any;
    page.onDateChange({ target: { value: '2026-11-15' } });
    adminTenantTransactions.mockClear();
    page.onPeriodChange({ target: { value: 'month' } });

    expect(adminTenantTransactions).toHaveBeenCalledWith('t1', '2026-11-01', '2026-11-30');
    fixture.destroy();
  });

  it('muestra los movimientos del negocio', () => {
    const fixture = TestBed.createComponent(AdminTenantTransactionsPage);
    fixture.detectChanges();
    const text: string = fixture.nativeElement.textContent;
    const page = fixture.componentInstance as any;

    expect(page.tenant()?.name).toBe('Cafe Cloud');
    expect(text).toContain('tx1');
    fixture.destroy();
  });
});
