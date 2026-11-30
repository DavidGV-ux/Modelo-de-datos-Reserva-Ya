import { ChangeDetectionStrategy, Component, OnDestroy, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { Service } from '../../../../shared/models/domain.model';
import { compressLogoFile, LOGO_RULES, logoErrorKind } from '../../../../shared/utils/image-compression';

export interface ServicePhotosDialogData {
  tenantId: string;
  service?: Service;
}

@Component({
  selector: 'app-service-photos-dialog',
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    TranslatePipe,
  ],
  template: `
    <h2 mat-dialog-title>{{ 'dashboard.service_photos' | translate }}</h2>
    <mat-dialog-content class="photos">
      <p>{{ 'dashboard.service_photos_hint' | translate }}</p>
      <div class="photos__grid">
        @for (preview of previews(); track $index) {
          <div class="photos__slot">
            @if (preview; as url) {
              <img [src]="url" [alt]="'dashboard.service_photos' | translate" crossorigin="anonymous" />
              <button
                mat-icon-button
                type="button"
                [attr.aria-label]="('owner.prof_photo_remove' | translate) + ' ' + ($index + 1)"
                (click)="clear($index)"
              >
                <mat-icon>delete</mat-icon>
              </button>
            }
          </div>
        }
      </div>
      <input #fileInput type="file" hidden multiple [attr.accept]="acceptedImageTypes" (change)="onFiles($event, fileInput)" />
      <button mat-stroked-button type="button" [disabled]="busy()" (click)="fileInput.click()">
        @if (busy()) {
          <mat-spinner diameter="18" />
        } @else {
          <mat-icon>photo_camera</mat-icon>
        }
        {{ 'dashboard.service_photos_add' | translate }}
      </button>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button" [disabled]="busy()">
        {{ 'common.cancel' | translate }}
      </button>
      <button mat-flat-button type="button" [disabled]="busy()" (click)="save()">
        {{ 'common.save' | translate }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .photos {
      min-width: 360px;

      p {
        color: var(--mat-sys-on-surface-variant);
        margin: 0 0 12px;
      }
    }

    .photos__grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
    }

    .photos__slot {
      position: relative;
      min-height: 120px;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: 12px;
      overflow: hidden;
      background: var(--mat-sys-surface-container);

      img {
        width: 100%;
        height: 100%;
        min-height: 120px;
        object-fit: cover;
      }

      button {
        position: absolute;
        top: 4px;
        right: 4px;
        background: var(--mat-sys-surface);
      }
    }

    @media (max-width: 520px) {
      .photos {
        min-width: 0;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServicePhotosDialog implements OnDestroy {
  private readonly data = inject<ServicePhotosDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<ServicePhotosDialog>);
  private readonly dashboard = inject(DashboardService);
  private readonly snackbar = inject(MatSnackBar);
  private readonly translate = inject(TranslateService);

  protected readonly acceptedImageTypes = LOGO_RULES.types.join(',');
  protected readonly busy = signal(false);
  protected readonly previews = signal<Array<string | null>>([
    this.data.service?.photos?.[0] ?? null,
    this.data.service?.photos?.[1] ?? null,
  ]);
  private readonly files = signal<Array<File | null>>([null, null]);
  private readonly removed = signal<number[]>([]);
  private readonly objectUrls: Array<string | null> = [null, null];

  protected onFiles(event: Event, input: HTMLInputElement): void {
    const picked = Array.from((event.target as HTMLInputElement).files ?? []).slice(0, 2);
    input.value = '';
    if (!picked.length) return;
    const emptySlot = this.previews().findIndex((url) => !url);
    const targets = picked.length === 2 || emptySlot < 0 ? [0, 1].slice(0, picked.length) : [emptySlot];
    picked.forEach((file, position) => {
      const slot = targets[position];
      if (this.objectUrls[slot]) URL.revokeObjectURL(this.objectUrls[slot] as string);
      const url = URL.createObjectURL(file);
      this.objectUrls[slot] = url;
      this.previews.update((list) => list.map((value, index) => (index === slot ? url : value)));
      this.removed.update((list) => list.filter((value) => value !== slot));
    });
    this.files.update((list) =>
      list.map((value, slot) => {
        const position = targets.indexOf(slot);
        return position >= 0 ? picked[position] : value;
      }),
    );
  }

  protected clear(slot: number): void {
    if (this.objectUrls[slot]) URL.revokeObjectURL(this.objectUrls[slot] as string);
    this.objectUrls[slot] = null;
    this.previews.update((list) => list.map((value, index) => (index === slot ? null : value)));
    this.files.update((list) => list.map((value, index) => (index === slot ? null : value)));
    if (this.data.service?.photos?.[slot]) {
      this.removed.update((list) => (list.includes(slot) ? list : [...list, slot]));
    }
  }

  protected async save(): Promise<void> {
    const selected = this.files();
    const service = this.data.service;
    if (!service) {
      this.dialogRef.close(selected);
      return;
    }

    this.busy.set(true);
    try {
      let updated = service;
      for (const slot of this.removed()) {
        updated = await firstValueFrom(
          this.dashboard.removeServicePhoto(this.data.tenantId, updated.id, updated.version, slot),
        );
      }
      for (const [slot, file] of selected.entries()) {
        if (!file) continue;
        const image = await compressLogoFile(file);
        updated = await firstValueFrom(
          this.dashboard.uploadServicePhoto(this.data.tenantId, updated.id, updated.version, slot, image),
        );
      }
      this.busy.set(false);
      this.dialogRef.close(updated);
    } catch (error) {
      this.busy.set(false);
      this.snackbar.open(
        this.translate.instant(`owner.prof_photo_error_${logoErrorKind(error)}`),
        'OK',
        { panelClass: 'app-error' },
      );
    }
  }

  ngOnDestroy(): void {
    this.objectUrls.forEach((url) => {
      if (url) URL.revokeObjectURL(url);
    });
  }
}
