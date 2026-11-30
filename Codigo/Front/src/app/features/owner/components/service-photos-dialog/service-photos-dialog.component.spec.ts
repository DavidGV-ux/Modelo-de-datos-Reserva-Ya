import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { ServicePhotosDialog } from './service-photos-dialog.component';

describe('ServicePhotosDialog', () => {
  const service = {
    id: 'svc1',
    tenantId: 'cafe-cloud',
    name: 'Cafe y pintura',
    price: 40000,
    currency: 'COP',
    durationMinutes: 180,
    active: true,
    version: 3,
    photos: ['foto-1.webp', null],
  };
  const close = vi.fn();
  const removeServicePhoto = vi.fn((_tenant: string, _id: string, version: number) =>
    of({ ...service, version: version + 1, photos: [null, null] }),
  );

  beforeEach(async () => {
    close.mockClear();
    removeServicePhoto.mockClear();
    await TestBed.configureTestingModule({
      imports: [ServicePhotosDialog],
      providers: [
        provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
        { provide: MAT_DIALOG_DATA, useValue: { tenantId: 'cafe-cloud', service } },
        { provide: MatDialogRef, useValue: { close } },
        { provide: DashboardService, useValue: { removeServicePhoto } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
  });

  it('pone una sola foto nueva en la ranura vacía', () => {
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:new');
    URL.revokeObjectURL = vi.fn();
    try {
      const fixture = TestBed.createComponent(ServicePhotosDialog);
      fixture.detectChanges();
      const file = new File(['x'], 'foto-2.webp', { type: 'image/webp' });

      (fixture.componentInstance as any).onFiles(
        { target: { files: [file] } } as unknown as Event,
        { value: 'x' } as HTMLInputElement,
      );

      const files = (fixture.componentInstance as any).files();
      expect(files[0]).toBeNull();
      expect(files[1]).toBe(file);
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('encadena el borrado con la versión devuelta por el backend', async () => {
    const fixture = TestBed.createComponent(ServicePhotosDialog);
    fixture.detectChanges();
    (fixture.componentInstance as any).removed.set([0]);

    await (fixture.componentInstance as any).save();

    expect(removeServicePhoto).toHaveBeenCalledWith('cafe-cloud', 'svc1', 3, 0);
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ version: 4 }));
  });
});
