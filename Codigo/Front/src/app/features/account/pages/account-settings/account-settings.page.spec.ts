import { MatSnackBar } from '@angular/material/snack-bar';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { AuthService } from '../../../../core/auth/auth.service';
import { PlatformService } from '../../../../features/platform/services/platform.service';
import { AccountSettingsPage } from './account-settings.page';

describe('AccountSettingsPage — panel independiente de datos', () => {
  const originalPhone = '+573001112233';
  let saveMeProfile: ReturnType<typeof vi.fn>;
  let startPhoneChange: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveMeProfile = vi.fn(() => of({ phone: originalPhone, city: 'Tunja' }));
    startPhoneChange = vi.fn(() => of({ id: 'pending-1', verificationToken: 'RY-abcdef123456' }));
    TestBed.configureTestingModule({
      imports: [AccountSettingsPage],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        {
          provide: AuthService,
          useValue: {
            ready: Promise.resolve(),
            session: () => ({ name: 'Ana', email: 'ana@test.com', roles: [], tenantIds: [] }),
          },
        },
        {
          provide: PlatformService,
          useValue: {
            meProfile: () => of({ phone: originalPhone, city: 'Tunja' }),
            saveMeProfile,
            startPhoneChange,
            resendPhoneChange: vi.fn(),
            phoneChangeStatus: () =>
              of({ verified: false, completed: false, expired: false, codeExpired: false }),
          },
        },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
      ],
    });
  });

  it('guarda nombre y correo sin iniciar verificación si el número no cambia', async () => {
    const fixture = TestBed.createComponent(AccountSettingsPage);
    fixture.detectChanges();

    const page = fixture.componentInstance as any;
    await page.ngOnInit();
    page.form.patchValue({
      name: 'Ana Perez',
      email: 'ana@test.com',
      phone: originalPhone,
      city: 'Tunja',
    });
    await page.save();

    expect(saveMeProfile).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Ana Perez', email: 'ana@test.com' }),
    );
    expect(startPhoneChange).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('con ?verify=1 espera a guardar para iniciar la verificación del número del perfil', async () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { queryParamMap: convertToParamMap({ verify: '1' }) } },
    });
    const fixture = TestBed.createComponent(AccountSettingsPage);
    fixture.detectChanges();

    const page = fixture.componentInstance as any;
    await page.ngOnInit();

    expect(startPhoneChange).not.toHaveBeenCalled();
    expect(page.verifying()).toBe(false);

    page.form.patchValue({ name: 'Ana Perez', email: 'ana@test.com', phone: originalPhone, city: 'Tunja' });
    await page.save();

    expect(startPhoneChange).toHaveBeenCalledWith(originalPhone);
    expect(page.verifying()).toBe(true);
    expect(page.verificationToken()).toBe('RY-abcdef123456');
    fixture.destroy();
  });

  it('con autostart=1 inicia la verificación tras guardar el diálogo de datos', async () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { queryParamMap: convertToParamMap({ verify: '1', autostart: '1' }) },
      },
    });
    const fixture = TestBed.createComponent(AccountSettingsPage);
    fixture.detectChanges();

    const page = fixture.componentInstance as any;
    await page.ngOnInit();

    expect(startPhoneChange).toHaveBeenCalledWith(originalPhone);
    expect(page.verifying()).toBe(true);
    fixture.destroy();
  });

  it('un cambio de número envía el token a WhatsApp sin mostrar el código', async () => {
    const fixture = TestBed.createComponent(AccountSettingsPage);
    fixture.detectChanges();

    const page = fixture.componentInstance as any;
    await page.ngOnInit();
    page.form.patchValue({
      name: 'Ana Perez',
      email: 'ana@test.com',
      phone: '+573009998877',
      city: 'Tunja',
    });
    await page.save();

    expect(saveMeProfile).toHaveBeenCalledWith(expect.objectContaining({ phone: originalPhone }));
    expect(startPhoneChange).toHaveBeenCalledWith('+573009998877');
    expect(page.verifying()).toBe(true);
    expect(page.verificationToken()).toBe('RY-abcdef123456');
    fixture.destroy();
  });
});
