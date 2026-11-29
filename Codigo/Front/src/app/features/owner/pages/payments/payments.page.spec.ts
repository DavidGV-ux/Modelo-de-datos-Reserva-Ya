import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { OwnerPaymentsPage } from './payments.page';

describe('OwnerPaymentsPage — cuenta bancaria desde Pagos', () => {
  const updateOwnerSettings = vi.fn(() => of({ version: 4, settings: {} }));

  beforeEach(() => {
    updateOwnerSettings.mockClear();
    TestBed.configureTestingModule({
      imports: [OwnerPaymentsPage],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        {
          provide: DashboardService,
          useValue: {
            ownerContext: () => of({ tenantId: 't1', role: 'owner' }),
            ownerOverview: () =>
              of({ tenant: { tenantId: 't1', name: 'Cafe' }, revenue: 0, commission: 0, movements: [] }),
            ownerAppointments: () => of({ tenant: { tenantId: 't1', name: 'Cafe' }, rows: [] }),
            ownerBranding: () =>
              of({
                tenantId: 't1',
                version: 3,
                settings: { bankName: 'Bancolombia', bankAccount: '1234567890' },
              }),
            updateOwnerSettings,
          },
        },
      ],
    });
  });

  it('precarga y guarda banco y número de cuenta', () => {
    const fixture = TestBed.createComponent(OwnerPaymentsPage);
    fixture.detectChanges();
    const page = fixture.componentInstance as any;

    expect(page.bankAccount()).toBe('1234567890');
    page.onBankName('Davivienda');
    page.onBankAccount('9876543210');
    page.saveBank();

    expect(updateOwnerSettings).toHaveBeenCalledWith('t1', 3, 'Davivienda', '9876543210');
    fixture.destroy();
  });
});
