import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { MySchedulePage } from './my-schedule.page';

describe('MySchedulePage — estado de la cita', () => {
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);

  const appt = (id: string, status: string) => ({
    id,
    status,
    startTime: noon.toISOString(),
    endTime: new Date(noon.getTime() + 30 * 60_000).toISOString(),
    clientInfo: { name: 'Ana' },
    serviceSnapshot: { name: 'Corte', price: 50000 },
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MySchedulePage],
      providers: [
        provideNoopAnimations(),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        {
          provide: DashboardService,
          useValue: {
            professionalContext: () => of({ tenantId: 't1', name: 'Barbería' }),
            professionalAgenda: () =>
              of({
                appointments: [appt('a1', 'confirmed'), appt('a2', 'cancelled')],
                availabilityBlocks: [],
              }),
          },
        },
      ],
    });
    TestBed.inject(TranslateService).setTranslation('es', {
      history: { status_confirmed: 'Confirmada', status_cancelled: 'Cancelada' },
    });
  });

  it('muestra cancelada y deshabilita el botón de completar', () => {
    const fixture = TestBed.createComponent(MySchedulePage);
    fixture.detectChanges();

    const items: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.schedule__item'));
    expect(items.length).toBe(2);
    expect(items[1]?.textContent).toContain('Cancelada');
    const button = items[1]?.querySelector('button') as HTMLButtonElement | null;
    expect(button?.disabled).toBe(true);
    fixture.destroy();
  });
});
