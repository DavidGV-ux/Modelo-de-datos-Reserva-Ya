import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBarModule, MatSnackBar } from '@angular/material/snack-bar';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { Currency } from '../../../../shared/models/domain.model';
import { compressLogoFile, logoErrorKind } from '../../../../shared/utils/image-compression';
import { ServicePhotosDialog } from '../service-photos-dialog/service-photos-dialog.component';

export interface ServiceDialogData {
  tenantId: string;
  currency: Currency;
}

@Component({
  selector: 'app-service-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    TranslatePipe,
  ],
  template: `
    <h2 mat-dialog-title>{{ 'dashboard.service_create_title' | translate }}</h2>
    <form [formGroup]="form" (submit)="submit()">
      <mat-dialog-content class="svc">
        <mat-form-field appearance="outline">
          <mat-label>{{ 'dashboard.service_name_label' | translate }}</mat-label>
          <input matInput formControlName="name" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>{{ 'dashboard.service_description_label' | translate }}</mat-label>
          <textarea matInput formControlName="description" rows="2"></textarea>
        </mat-form-field>

        <div class="svc__row">
          <mat-form-field appearance="outline">
            <mat-label>{{ 'dashboard.service_duration_label' | translate }}</mat-label>
            <input matInput formControlName="durationMinutes" type="number" min="1" />
            <mat-hint>{{ 'common.minutes' | translate }}</mat-hint>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>{{ 'dashboard.service_price_label' | translate }}</mat-label>
            <input matInput formControlName="price" type="number" min="0" step="0.01" />
            <mat-hint>{{ data.currency }}</mat-hint>
          </mat-form-field>
        </div>

        <div class="svc__photos">
          <span>{{ 'dashboard.service_photos' | translate }}</span>
          <button mat-stroked-button type="button" (click)="openPhotos()">
            <mat-icon>photo_camera</mat-icon>
            {{ 'dashboard.service_photos_add' | translate }}
          </button>
          @if (selectedCount()) {
            <small>{{ selectedCount() }} / 2</small>
          }
        </div>
      </mat-dialog-content>

      <mat-dialog-actions align="end">
        <button mat-button mat-dialog-close type="button">
          {{ 'common.cancel' | translate }}
        </button>
        <button mat-flat-button [disabled]="form.invalid || submitting()">
          @if (submitting()) {
            <mat-spinner diameter="20" />
          } @else {
            {{ 'dashboard.service_create_submit' | translate }}
          }
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .svc {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 400px;
      padding-top: 8px;
    }
    .svc__row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
    }
    .svc__photos {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      padding-top: 8px;
    }
    .svc__photos small {
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 520px) {
      .svc {
        min-width: 0;
        width: 100%;
      }
      .svc__row {
        grid-template-columns: 1fr;
        gap: 4px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServiceDialog {
  protected readonly submitting = signal(false);
  protected readonly photoFiles = signal<Array<File | null>>([null, null]);
  protected readonly selectedCount = computed(() => this.photoFiles().filter(Boolean).length);

  protected openPhotos(): void {
    this.dialog
      .open(ServicePhotosDialog, { data: { tenantId: this.data.tenantId }, width: '480px' })
      .afterClosed()
      .subscribe((files: Array<File | null> | undefined) => {
        if (files) this.photoFiles.set(files);
      });
  }

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      validators: [Validators.required, Validators.minLength(2)],
    }),
    description: new FormControl('', {
      validators: [Validators.maxLength(240)],
    }),
    durationMinutes: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(1)],
    }),
    price: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0)],
    }),
  });

  protected readonly data = inject<ServiceDialogData>(MAT_DIALOG_DATA);
  private readonly dialog = inject(MatDialog);
  private readonly dashboard = inject(DashboardService);
  private readonly snackbar = inject(MatSnackBar);
  private readonly translate = inject(TranslateService);
  private readonly dialogRef = inject(MatDialogRef<ServiceDialog>);

  submit(): void {
    if (this.form.invalid) return;
    const v = this.form.value;
    if (v.name == null || v.durationMinutes == null || v.price == null) return;

    this.submitting.set(true);
    this.dashboard
      .createService(this.data.tenantId, {
        name: v.name,
        description: v.description || undefined,
        durationMinutes: v.durationMinutes,
        price: v.price,
        currency: this.data.currency,
      })
      .subscribe({
        next: async (created) => {
          try {
            let version = created.version;
            for (const [slot, file] of this.photoFiles().entries()) {
              if (!file) continue;
              const image = await compressLogoFile(file);
              const updated = await firstValueFrom(
                this.dashboard.uploadServicePhoto(this.data.tenantId, created.id, version, slot, image),
              );
              version = updated.version;
            }
            this.submitting.set(false);
            this.dialogRef.close(true);
            const { default: Swal } = await import('sweetalert2');
            await Swal.fire({
              icon: 'info',
              title: this.translate.instant('dashboard.service_created_hint'),
              confirmButtonText: this.translate.instant('common.close'),
              customClass: { popup: 'ry-swal' },
            });
          } catch (error) {
            this.submitting.set(false);
            this.snackbar.open(
              this.translate.instant(`owner.prof_photo_error_${logoErrorKind(error)}`),
              'OK',
              { panelClass: 'app-error' },
            );
          }
        },
        error: (err) => {
          this.submitting.set(false);
          const detail =
            typeof err?.error?.message === 'string'
              ? err.error.message
              : 'dashboard.service_error';
          this.snackbar.open(detail, undefined, {
            duration: 4000,
            panelClass: 'snackbar-error',
          });
        },
      });
  }
}