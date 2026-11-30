import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { PlatformService } from '../../../platform/services/platform.service';
import { InviteProfessionalDialog } from './invite-professional-dialog.component';

vi.mock('country-state-city', () => ({
  Country: {
    getAllCountries: () => [{ isoCode: 'CO', name: 'Colombia', phonecode: '57', flag: '' }],
  },
}));

describe('InviteProfessionalDialog', () => {
  const createProfessional = vi.fn(() =>
    of({
      professional: { id: 'pr1', tenantId: 'cafe-cloud', name: 'Ana Pérez', keycloakUserId: 'kc1' },
      temporaryPassword: 'Ry9!temporal123',
    }),
  );
  const inviteProfessional = vi.fn(() =>
    of({ invitation: { id: 'inv1', status: 'pending' as const }, name: 'Ana Pérez' }),
  );

  function setup(mode: 'create' | 'invite') {
    TestBed.configureTestingModule({
      imports: [InviteProfessionalDialog],
      providers: [
        provideNoopAnimations(),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        { provide: MAT_DIALOG_DATA, useValue: { tenantId: 'cafe-cloud', services: [], mode } },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
        { provide: PlatformService, useValue: { createProfessional, inviteProfessional } },
      ],
    });
    const fixture = TestBed.createComponent(InviteProfessionalDialog);
    fixture.detectChanges();
    return fixture.componentInstance as any;
  }

  beforeEach(() => {
    createProfessional.mockClear();
    inviteProfessional.mockClear();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  });

  it('crea la cuenta con teléfono y muestra la clave temporal para copiar', async () => {
    const page = setup('create');
    await vi.waitFor(() => expect(page.countries().length).toBeGreaterThan(0));
    page.scheduleInvalid.set(false);
    page.form.setValue({
      name: 'Ana',
      lastName: 'Pérez',
      title: '',
      email: 'ana@example.com',
      phoneCountry: 'CO',
      phone: '3001112233',
      serviceIds: ['svc1'],
    });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    page.submit();

    expect(createProfessional).toHaveBeenCalledWith(
      'cafe-cloud',
      expect.objectContaining({
        name: 'Ana',
        lastName: 'Pérez',
        email: 'ana@example.com',
        phone: '+573001112233',
      }),
    );
    expect(inviteProfessional).not.toHaveBeenCalled();
    expect(page.temporaryPassword()).toBe('Ry9!temporal123');
    await page.copyPassword();
    expect(writeText).toHaveBeenCalledWith('Ry9!temporal123');
    expect(page.copied()).toBe(true);
  });

  it('invita sin pedir nombre, teléfono ni clave', async () => {
    const page = setup('invite');
    await vi.waitFor(() => expect(page.countries().length).toBeGreaterThan(0));
    page.scheduleInvalid.set(false);
    page.form.setValue({
      name: '',
      lastName: '',
      title: '',
      email: 'ana@example.com',
      phoneCountry: 'CO',
      phone: '',
      serviceIds: ['svc1'],
    });

    page.submit();

    expect(inviteProfessional).toHaveBeenCalledWith(
      'cafe-cloud',
      expect.objectContaining({ email: 'ana@example.com', serviceIds: ['svc1'] }),
    );
    expect(createProfessional).not.toHaveBeenCalled();
    expect(page.temporaryPassword()).toBeNull();
  });
});
