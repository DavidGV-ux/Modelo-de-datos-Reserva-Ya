import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { AdminTenantsPage } from './tenants.page';

describe('AdminTenantsPage — cuentas bancarias, filtros y detalle', () => {
  const adminSettlements = vi.fn(() => of([]));
  const adminTenants = vi.fn(() =>
    of([
      {
        tenantId: 't1',
        slug: 'cafe-cloud',
        name: 'Cafe Cloud',
        country: 'CO',
        plan: 'Básico',
        commission: 5,
        status: 'active' as const,
        bankName: 'Bancolombia',
        bankAccount: '1234567890',
        bankAccountLast4: '7890',
      },
    ]),
  );

  beforeEach(() => {
    adminSettlements.mockClear();
    TestBed.configureTestingModule({
      imports: [AdminTenantsPage],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        {
          provide: DashboardService,
          useValue: {
            adminTenants,
            adminSettlements,
            downloadSettlementsCsv: vi.fn(() => of(new Blob())),
          },
        },
      ],
    });
  });

  it('muestra el banco y la cuenta de cada negocio', () => {
    const fixture = TestBed.createComponent(AdminTenantsPage);
    fixture.detectChanges();
    const text: string = fixture.nativeElement.textContent;

    expect(text).toContain('Bancolombia');
    expect(text).toContain('1234567890');
    fixture.destroy();
  });

  it('envía el rango del filtro al consultar liquidaciones', () => {
    const fixture = TestBed.createComponent(AdminTenantsPage);
    fixture.detectChanges();
    const page = fixture.componentInstance as any;
    page.onDateChange({ target: { value: '2026-11-15' } });
    adminSettlements.mockClear();
    page.onPeriodChange({ target: { value: 'week' } });

    expect(adminSettlements).toHaveBeenCalledWith('2026-11-09', '2026-11-15');
    fixture.destroy();
  });

  it('muestra los motivos de liquidación traducidos', () => {
    adminSettlements.mockReturnValueOnce(
      of([
        {
          tenantId: 't1',
          slug: 'negocio-uno',
          name: 'Negocio Uno',
          currency: 'COP',
          completedAppointments: 0,
          approvedTransactions: 1,
          income: 38000,
          refunds: 0,
          net: 38000,
          reasons: ['unlinked_payment'],
        },
      ]) as any,
    );
    TestBed.inject(TranslateService).setTranslation('es', {
      dashboard: { settlement_reason_unlinked_payment: 'Pago aprobado sin cita completada' },
    });
    const fixture = TestBed.createComponent(AdminTenantsPage);
    fixture.detectChanges();
    const text: string = fixture.nativeElement.textContent;

    expect(text).toContain('Pago aprobado sin cita completada');
    expect(text).not.toContain('unlinked_payment');
    fixture.destroy();
  });

  it('abre las transacciones al hacer clic en el nombre del negocio', () => {
    const fixture = TestBed.createComponent(AdminTenantsPage);
    fixture.detectChanges();
    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('a.tenants__link');

    expect(link.getAttribute('href')).toBe('/app/admin/tenants/t1');
    fixture.destroy();
  });
});
