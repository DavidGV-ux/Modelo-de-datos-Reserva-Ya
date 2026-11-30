import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PlatformService } from '../../../platform/services/platform.service';
import { Service, WeeklySchedule } from '../../../../shared/models/domain.model';
import { WeeklyScheduleEditor } from '../weekly-schedule-editor/weekly-schedule-editor.component';
import { noDigitsValidator } from '../../../../shared/utils/text-validation';

export interface InviteProfessionalDialogData {
  tenantId: string;
  services: Service[];
}

@Component({
  selector: 'app-invite-professional-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    TranslatePipe,
    WeeklyScheduleEditor,
  ],
  template: `
    @if (temporaryPassword()) {
      <h2 mat-dialog-title>{{ 'owner.invite_done_title' | translate }}</h2>
      <mat-dialog-content class="invite">
        <p>{{ 'owner.invite_done_text' | translate }}</p>
        <div class="invite__secret">
          <code>{{ temporaryPassword() }}</code>
          <button mat-stroked-button type="button" (click)="copyPassword()">
            {{ (copied() ? 'owner.invite_copied' : 'owner.invite_copy') | translate }}
          </button>
        </div>
        <p class="invite__note">{{ 'owner.invite_warning' | translate }}</p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-flat-button mat-dialog-close type="button">
          {{ 'common.close' | translate }}
        </button>
      </mat-dialog-actions>
    } @else {
    <form [formGroup]="form" (submit)="submit()">
      <h2 mat-dialog-title>{{ 'owner.invite_title' | translate }}</h2>
      <mat-dialog-content class="invite">
        <p class="invite__note">{{ 'owner.invite_note' | translate }}</p>

        <mat-form-field appearance="outline">
          <mat-label>{{ 'auth.register.first_name_label' | translate }}</mat-label>
          <input matInput formControlName="name" />
          @if (form.controls.name.hasError('noDigits')) {
            <mat-error>{{ 'owner.name_no_digits' | translate }}</mat-error>
          }
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>{{ 'auth.register.last_name_label' | translate }}</mat-label>
          <input matInput formControlName="lastName" />
          @if (form.controls.lastName.hasError('noDigits')) {
            <mat-error>{{ 'owner.name_no_digits' | translate }}</mat-error>
          }
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>{{ 'owner.invite_email_label' | translate }}</mat-label>
          <input matInput formControlName="email" type="email" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>{{ 'owner.invite_title_label' | translate }}</mat-label>
          <input matInput formControlName="title" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>{{ 'owner.invite_services_label' | translate }}</mat-label>
          <mat-select formControlName="serviceIds" multiple>
            @for (service of activeServices(); track service.id) {
              <mat-option [value]="service.id">{{ service.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>

        <p class="invite__schedule-title">{{ 'owner.schedule_edit_title' | translate }}</p>
        <app-weekly-schedule-editor
          [schedule]="null"
          (valueChange)="onScheduleValue($event)"
          (validChange)="onScheduleValid($event)"
        />
      </mat-dialog-content>

      <mat-dialog-actions align="end">
        <button mat-button mat-dialog-close type="button">
          {{ 'common.cancel' | translate }}
        </button>
        <button mat-flat-button [disabled]="form.invalid || scheduleInvalid() || submitting()">
          @if (submitting()) {
            <mat-spinner diameter="20" />
          } @else {
            {{ 'owner.invite_submit' | translate }}
          }
        </button>
      </mat-dialog-actions>
    </form>
    }
  `,
  styles: `
    .invite {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 380px;
      padding-top: 8px;
    }
    .invite__note {
      color: var(--mat-sys-on-surface-variant);
      font-size: 13px;
      margin: 0 0 12px;
    }
    .invite__schedule-title {
      margin: 16px 0 0;
      font-weight: 600;
    }
    .invite__secret {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      padding: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
    }
    .invite__secret code {
      font-size: 16px;
      user-select: all;
    }
    @media (max-width: 520px) {
      .invite {
        min-width: 0;
        width: 100%;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InviteProfessionalDialog {
  protected readonly submitting = signal(false);
  protected readonly scheduleInvalid = signal(false);
  protected readonly temporaryPassword = signal<string | null>(null);
  protected readonly copied = signal(false);

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      validators: [Validators.required, Validators.minLength(2), noDigitsValidator],
    }),
    lastName: new FormControl('', {
      validators: [Validators.required, Validators.minLength(2), noDigitsValidator],
    }),
    email: new FormControl('', {
      validators: [Validators.required, Validators.email],
    }),
    title: new FormControl('', {
      validators: [Validators.maxLength(80)],
    }),
    serviceIds: new FormControl<string[]>([], {
      validators: [Validators.required],
    }),
  });

  private readonly data = inject<InviteProfessionalDialogData>(MAT_DIALOG_DATA);
  private readonly platform = inject(PlatformService);
  private readonly translate = inject(TranslateService);
  private readonly dialogRef = inject(MatDialogRef<InviteProfessionalDialog>);

  private schedule: WeeklySchedule | null = null;

  protected activeServices(): Service[] {
    return this.data.services.filter((s) => s.active);
  }

  protected onScheduleValue(value: WeeklySchedule): void {
    this.schedule = value;
  }

  protected onScheduleValid(valid: boolean): void {
    this.scheduleInvalid.set(!valid);
  }

  protected async copyPassword(): Promise<void> {
    const password = this.temporaryPassword();
    if (!password || !navigator.clipboard) return;
    await navigator.clipboard.writeText(password);
    this.copied.set(true);
  }

  submit(): void {
    if (this.form.invalid || this.scheduleInvalid()) return;
    const v = this.form.value;
    if (!v.name || !v.lastName || !v.email || !v.serviceIds?.length) return;

    this.submitting.set(true);
    this.platform
      .inviteProfessional(this.data.tenantId, {
        name: v.name,
        lastName: v.lastName,
        email: v.email,
        title: v.title || undefined,
        serviceIds: v.serviceIds,
        weeklySchedule: this.schedule ?? undefined,
      })
      .subscribe({
        next: async (result) => {
          this.submitting.set(false);
          if (result.temporaryPassword) {
            this.temporaryPassword.set(result.temporaryPassword);
            return;
          }
          this.dialogRef.close(true);
          const { default: Swal } = await import('sweetalert2');
          await Swal.fire({
            icon: 'success',
            title: this.translate.instant('owner.invite_done_inbox'),
            confirmButtonText: this.translate.instant('common.close'),
            customClass: { popup: 'ry-swal' },
          });
        },
        error: async () => {
          this.submitting.set(false);
          const { default: Swal } = await import('sweetalert2');
          await Swal.fire({
            icon: 'error',
            title: this.translate.instant('owner.invite_error'),
            confirmButtonText: this.translate.instant('common.close'),
            customClass: { popup: 'ry-swal' },
          });
        },
      });
  }
}