import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { PlatformService } from '../../../platform/services/platform.service';
import { InviteProfessionalDialog } from './invite-professional-dialog.component';

describe('InviteProfessionalDialog', () => {
  const inviteProfessional = vi.fn(() =>
    of({
      professional: { id: 'pr1', tenantId: 'cafe-cloud', name: 'Ana Pérez', keycloakUserId: 'kc1' },
      linkedExistingAccount: false,
      temporaryPassword: 'Ry9!temporal123',
    }),
  );

  beforeEach(() => {
    inviteProfessional.mockClear();
    TestBed.configureTestingModule({
      imports: [InviteProfessionalDialog],
      providers: [
        provideNoopAnimations(),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        { provide: MAT_DIALOG_DATA, useValue: { tenantId: 'cafe-cloud', services: [] } },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
        { provide: PlatformService, useValue: { inviteProfessional } },
      ],
    });
  });

  it('muestra y copia la clave temporal devuelta por el back', async () => {
    const fixture = TestBed.createComponent(InviteProfessionalDialog);
    fixture.detectChanges();
    const page = fixture.componentInstance as any;
    page.scheduleInvalid.set(false);
    page.form.setValue({
      name: 'Ana',
      lastName: 'Pérez',
      title: '',
      email: 'ana@example.com',
      serviceIds: ['svc1'],
    });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    page.submit();

    expect(inviteProfessional).toHaveBeenCalledWith(
      'cafe-cloud',
      expect.objectContaining({ name: 'Ana', lastName: 'Pérez', email: 'ana@example.com' }),
    );
    expect(page.temporaryPassword()).toBe('Ry9!temporal123');
    await page.copyPassword();
    expect(writeText).toHaveBeenCalledWith('Ry9!temporal123');
    expect(page.copied()).toBe(true);
  });
});
