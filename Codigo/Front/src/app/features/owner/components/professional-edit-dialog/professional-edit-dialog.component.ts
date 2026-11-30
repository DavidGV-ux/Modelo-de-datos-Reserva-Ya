import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Professional, Service } from '../../../../shared/models/domain.model';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { noDigitsValidator } from '../../../../shared/utils/text-validation';

export interface ProfessionalEditDialogData {
  tenantId: string;
  professional: Professional;
}

@Component({
  selector: 'app-professional-edit-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    TranslatePipe,
  ],
  template: `
    <h2 mat-dialog-title>{{ 'owner.edit_title' | translate }}</h2>
    <form [formGroup]="form" (submit)="submit()">
      <mat-dialog-content class="ped">
        <mat-form-field appearance="outline">
          <mat-label>{{ 'owner.invite_name_label' | translate }}</mat-label>
          <input matInput formControlName="name" />
          @if (form.controls.name.hasError('noDigits')) {
            <mat-error>{{ 'owner.name_no_digits' | translate }}</mat-error>
          }
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>{{ 'owner.invite_title_label' | translate }}</mat-label>
          <input matInput formControlName="title" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>{{ 'owner.invite_services_label' | translate }}</mat-label>
          <mat-select formControlName="serviceIds" multiple>
            @for (service of services(); track service.id) {
              <mat-option [value]="service.id">{{ service.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>

        <mat-slide-toggle formControlName="active">
          {{ 'owner.invite_active' | translate }}
        </mat-slide-toggle>
      </mat-dialog-content>

      <mat-dialog-actions align="end">
        <button mat-button class="ped__delete" type="button" (click)="remove()" [disabled]="submitting()">
          {{ 'owner.edit_delete' | translate }}
        </button>
        <button mat-button mat-dialog-close type="button">
          {{ 'common.cancel' | translate }}
        </button>
        <button mat-flat-button [disabled]="form.invalid || submitting()">
          @if (submitting()) {
            <mat-spinner diameter="20" />
          } @else {
            {{ 'owner.edit_save' | translate }}
          }
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .ped {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 380px;
      padding-top: 8px;
    }
    .ped__delete {
      margin-right: auto;
      color: var(--mat-sys-error);
    }
    @media (max-width: 520px) {
      .ped {
        min-width: 0;
        width: 100%;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfessionalEditDialog {
  protected readonly submitting = signal(false);
  protected readonly services = signal<Service[]>([]);

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      validators: [Validators.required, Validators.minLength(2), noDigitsValidator],
    }),
    title: new FormControl('', {
      validators: [Validators.maxLength(80)],
    }),
    serviceIds: new FormControl<string[]>([], { nonNullable: true }),
    active: new FormControl<boolean>(true, { nonNullable: true }),
  });

  protected readonly data = inject<ProfessionalEditDialogData>(MAT_DIALOG_DATA);
  private readonly dashboard = inject(DashboardService);
  private readonly translate = inject(TranslateService);
  private readonly dialogRef = inject(MatDialogRef<ProfessionalEditDialog>);

  constructor() {
    this.form.controls['name'].setValue(this.data.professional.name);
    this.form.controls['title'].setValue(this.data.professional.title ?? '');
    this.form.controls['serviceIds'].setValue([...this.data.professional.serviceIds]);
    this.form.controls['active'].setValue(this.data.professional.active);
    this.dashboard.ownerServices(this.data.tenantId).subscribe((list) => this.services.set(list));
  }

  submit(): void {
    if (this.form.invalid) return;
    const v = this.form.value;
    if (!v.name) return;

    this.submitting.set(true);
    this.dashboard
      .updateProfessional(this.data.tenantId, this.data.professional.id, this.data.professional.version, {
        name: v.name.trim(),
        title: v.title?.trim() || undefined,
        serviceIds: v.serviceIds,
        active: v.active,
      })
      .subscribe({
        next: async () => {
          this.submitting.set(false);
          this.dialogRef.close(true);
          const { default: Swal } = await import('sweetalert2');
          await Swal.fire({
            icon: 'success',
            title: this.translate.instant('owner.edit_save_done'),
            confirmButtonText: this.translate.instant('common.close'),
            customClass: { popup: 'ry-swal' },
          });
        },
        error: async () => {
          this.submitting.set(false);
          const { default: Swal } = await import('sweetalert2');
          await Swal.fire({
            icon: 'error',
            title: this.translate.instant('owner.edit_save_error'),
            confirmButtonText: this.translate.instant('common.close'),
            customClass: { popup: 'ry-swal' },
          });
        },
      });
  }

  async remove(): Promise<void> {
    this.dialogRef.close();
    const { default: Swal } = await import('sweetalert2');
    const confirmed = await Swal.fire({
      icon: 'warning',
      title: this.translate.instant('owner.edit_delete_confirm', { name: this.data.professional.name }),
      showCancelButton: true,
      confirmButtonText: this.translate.instant('owner.edit_delete'),
      cancelButtonText: this.translate.instant('common.cancel'),
      customClass: { popup: 'ry-swal' },
    });
    if (!confirmed.isConfirmed) return;

    this.submitting.set(true);
    this.dashboard
      .deleteProfessional(this.data.tenantId, this.data.professional.id, this.data.professional.version)
      .subscribe({
        next: async () => {
          this.submitting.set(false);
          this.dialogRef.close(true);
          await Swal.fire({
            icon: 'success',
            title: this.translate.instant('owner.edit_delete_done'),
            confirmButtonText: this.translate.instant('common.close'),
            customClass: { popup: 'ry-swal' },
          });
        },
        error: async () => {
          this.submitting.set(false);
          await Swal.fire({
            icon: 'error',
            title: this.translate.instant('owner.edit_delete_error'),
            confirmButtonText: this.translate.instant('common.close'),
            customClass: { popup: 'ry-swal' },
          });
        },
      });
  }
}
