import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { ApiService } from '../../../../core/http/api.service';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { Appointment } from '../../../../shared/models/domain.model';
import { ClientMyAppointmentsPage } from './my-appointments.page';

describe('ClientMyAppointmentsPage — devoluciones', () => {
  const cancelWithRefund = vi.fn(() => of({}));
  const createStudyRefund = vi.fn(() => of({}));
  const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

  const appointment = (startHours: number, overrides: Partial<Appointment> = {}): Appointment => ({
    id: 'a1',
    tenantId: 't1',
    professionalId: 'p1',
    serviceId: 's1',
    serviceSnapshot: { serviceId: 's1', name: 'Corte', price: 100000, currency: 'COP', durationMinutes: 60 },
    commissionRateSnapshot: 0,
    planIdSnapshot: 'plan1',
    source: 'web',
    clientInfo: { name: 'Ana', habeasDataConsent: true },
    startTime: hoursFromNow(startHours),
    endTime: hoursFromNow(startHours + 1),
    status: 'confirmed',
    paymentStatus: 'approved',
    paidAmount: 100000,
    needsReassignment: false,
    version: 1,
    ...overrides,
  });

  let appointments: Appointment[];
  let windowHours = 24;

  beforeEach(() => {
    appointments = [];
    windowHours = 24;
    cancelWithRefund.mockClear();
    createStudyRefund.mockClear();
    TestBed.configureTestingModule({
      imports: [ClientMyAppointmentsPage],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        {
          provide: DashboardService,
          useValue: {
            myTenants: () => of([{ tenantId: 't1', slug: 'cafe', name: 'Cafe', role: 'client', roles: ['client'] }]),
            allAppointments: () => of(appointments),
            cancelWithRefund,
            createStudyRefund,
          },
        },
        {
          provide: ApiService,
          useValue: {
            get: () => of({ settings: { cancellationToleranceHours: windowHours } }),
          },
        },
      ],
    });
  });

  const create = () => {
    const fixture = TestBed.createComponent(ClientMyAppointmentsPage);
    fixture.detectChanges();
    return { fixture, page: fixture.componentInstance as any };
  };

  const categories = (fixture: ReturnType<typeof create>['fixture']) =>
    Array.from(fixture.nativeElement.querySelectorAll('.refund-form__categories button')).map((b) =>
      (b as HTMLElement).textContent?.trim(),
    );

  it('la tarjeta solo muestra el botón que abre el formulario de devolución', () => {
    appointments = [appointment(48)];
    const { fixture } = create();

    const labels = Array.from(fixture.nativeElement.querySelectorAll('.appointment__side button')).map((b) =>
      (b as HTMLElement).textContent?.trim(),
    );
    expect(labels).toEqual(['refunds.request']);
  });

  it('dentro de la ventana solo ofrece la devolución por cancelación', () => {
    appointments = [appointment(48)];
    const { fixture, page } = create();
    page.openForm(appointments[0]);
    fixture.detectChanges();

    expect(page.category()).toBe('cancellation');
    expect(categories(fixture)).toEqual(['refunds.category_cancellation']);
  });

  it('usa la ventana configurada del negocio, no un valor fijo de 24 horas', () => {
    windowHours = 12;
    appointments = [appointment(20)];
    const { page } = create();

    expect(page.canCancel(appointments[0])).toBe(true);
    expect(page.canRequestRefund(appointments[0])).toBe(true);
  });

  it('fuera de la ventana solo ofrece la devolución con estudio', () => {
    appointments = [appointment(2)];
    const { fixture, page } = create();
    page.openForm(appointments[0]);
    fixture.detectChanges();

    expect(page.category()).toBe('study');
    expect(categories(fixture)).toEqual(['refunds.category_study']);
  });

  it('una cita pasada o no asistida es elegible, pero no cancelable', () => {
    appointments = [appointment(-2, { status: 'no_show' }), appointment(48, { status: 'no_show' })];
    const { page } = create();

    expect(page.canRequestRefund(appointments[0])).toBe(true);
    expect(page.canCancel(appointments[0])).toBe(false);
    expect(page.canRequestRefund(appointments[1])).toBe(true);
    expect(page.canCancel(appointments[1])).toBe(false);
  });

  it('oculta el panel si la cita no está pagada o ya está cancelada', () => {
    appointments = [
      appointment(2, { paymentStatus: 'pending' }),
      appointment(2, { status: 'cancelled' }),
      appointment(2, { status: 'needs_reassignment' }),
    ];
    const { page } = create();

    for (const item of appointments) {
      expect(page.canRequestRefund(item)).toBe(false);
    }
  });

  it('muestra banco y cuenta solo al elegir otra cuenta y envía el destino', async () => {
    appointments = [appointment(2)];
    const { fixture, page } = create();
    page.openForm(appointments[0]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.refund-form__bank input')).toHaveLength(0);

    page.destination.set('bank');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.refund-form__bank input')).toHaveLength(2);

    page.message.set('El servicio no se prestó como se acordó en la reserva.');
    page.bankName.set('Bancolombia');
    page.accountNumber.set('1234567890');
    await page.submit(appointments[0]);

    expect(createStudyRefund).toHaveBeenCalledWith('t1', 'a1', {
      message: 'El servicio no se prestó como se acordó en la reserva.',
      destination: 'bank',
      bank: { bankName: 'Bancolombia', accountNumber: '1234567890' },
      evidence: [],
    });
  });

  it('envía reason en la cancelación al método de pago original', async () => {
    appointments = [appointment(48)];
    const { page } = create();
    page.openForm(appointments[0]);
    page.message.set('No puedo asistir');
    await page.submit(appointments[0]);

    expect(cancelWithRefund).toHaveBeenCalledWith('t1', 'a1', {
      reason: 'No puedo asistir',
      destination: 'original',
      bank: undefined,
    });
    expect(createStudyRefund).not.toHaveBeenCalled();
  });
});
