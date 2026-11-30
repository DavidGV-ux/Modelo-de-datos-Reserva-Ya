import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { PlatformService } from '../../../platform/services/platform.service';
import { InvitationsPage } from './invitations.page';

vi.mock('sweetalert2', () => ({ default: { fire: vi.fn(async () => {}) } }));

describe('InvitationsPage', () => {
  const respondInvitation = vi.fn(() => of({ tenantId: 'cafe-cloud', status: 'accepted' }));
  const invalidateTenants = vi.fn();

  beforeEach(() => {
    respondInvitation.mockClear();
    invalidateTenants.mockClear();
    TestBed.configureTestingModule({
      imports: [InvitationsPage],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        {
          provide: PlatformService,
          useValue: {
            invitations: () =>
              of([
                {
                  id: 'inv1',
                  tenantId: 'cafe-cloud',
                  businessName: 'Café Cloud',
                  email: 'ana@example.com',
                  name: 'Ana Pérez',
                  status: 'pending',
                  createdAt: '2026-11-30T00:00:00.000Z',
                },
              ]),
            respondInvitation,
          },
        },
        { provide: DashboardService, useValue: { invalidateTenants } },
      ],
    });
  });

  it('acepta una invitación y actualiza la bandeja', async () => {
    const fixture = TestBed.createComponent(InvitationsPage);
    fixture.detectChanges();
    const page = fixture.componentInstance as any;
    await page.ngOnInit();

    await page.respond({ id: 'inv1' }, true);

    expect(respondInvitation).toHaveBeenCalledWith('inv1', true);
    expect(page.items()[0].status).toBe('accepted');
    expect(invalidateTenants).toHaveBeenCalled();
  });
});
