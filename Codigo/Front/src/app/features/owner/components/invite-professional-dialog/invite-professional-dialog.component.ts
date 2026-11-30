import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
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
  mode: 'create' | 'invite';
}

type CountryOption = { isoCode: string; name: string; phonecode: string; flag: string };

let countryCache: CountryOption[] | null = null;
async function loadCountries(): Promise<CountryOption[]> {
  if (countryCache) return countryCache;
  const csc = await import('country-state-city');
  countryCache = csc.Country.getAllCountries()
    .map((c) => ({
      isoCode: c.isoCode,
      name: c.name,
      phonecode: String(c.phonecode ?? ''),
      flag: c.flag ?? '',
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return countryCache;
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
      <h2 mat-dialog-title>{{ 'owner.create_done_title' | translate }}</h2>
      <mat-dialog-content class="invite">
        <p>{{ 'owner.create_done_text' | translate }}</p>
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
      <h2 mat-dialog-title>
        {{ (isCreate ? 'owner.create_title' : 'owner.invite_title') | translate }}
      </h2>
      <mat-dialog-content class="invite">
        <p class="invite__note">
          {{ (isCreate ? 'owner.create_note' : 'owner.invite_note') | translate }}
        </p>

        @if (isCreate) {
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
        }

        <mat-form-field appearance="outline">
          <mat-label>{{ 'owner.invite_email_label' | translate }}</mat-label>
          <input matInput formControlName="email" type="email" />
        </mat-form-field>

        @if (isCreate) {
          <mat-form-field appearance="outline">
            <mat-label>{{ 'profile.phone_country_label' | translate }}</mat-label>
            <mat-select formControlName="phoneCountry">
              @for (country of countries(); track country.isoCode) {
                <mat-option [value]="country.isoCode">
                  {{ country.flag }} {{ country.name }} (+{{ country.phonecode }})
                </mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>{{ 'owner.create_phone_label' | translate }}</mat-label>
            <span matPrefix class="invite__prefix">+{{ phoneCode() }}&nbsp;</span>
            <input matInput formControlName="phone" type="tel" autocomplete="tel-national" />
            <mat-hint>{{ 'owner.create_phone_hint' | translate }}</mat-hint>
          </mat-form-field>
        }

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
            {{ (isCreate ? 'owner.create_submit' : 'owner.invite_submit') | translate }}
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
    .invite__prefix {
      color: var(--mat-sys-on-surface-variant);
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

  private readonly data = inject<InviteProfessionalDialogData>(MAT_DIALOG_DATA);
  private readonly platform = inject(PlatformService);
  private readonly translate = inject(TranslateService);
  private readonly dialogRef = inject(MatDialogRef<InviteProfessionalDialog>);

  protected readonly isCreate = this.data.mode === 'create';

  protected readonly countries = signal<CountryOption[]>([]);
  protected readonly phoneCode = computed(
    () =>
      this.countries().find((c) => c.isoCode === this.form.controls.phoneCountry.value)?.phonecode ?? '57',
  );

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      validators: this.isCreate
        ? [Validators.required, Validators.minLength(2), noDigitsValidator]
        : [],
    }),
    lastName: new FormControl('', {
      validators: this.isCreate
        ? [Validators.required, Validators.minLength(2), noDigitsValidator]
        : [],
    }),
    email: new FormControl('', {
      validators: [Validators.required, Validators.email],
    }),
    phoneCountry: new FormControl('CO', { nonNullable: true }),
    phone: new FormControl('', {
      validators: this.isCreate
        ? [Validators.required, Validators.minLength(7), Validators.pattern(/^\+?[0-9\s()-]+$/)]
        : [],
    }),
    title: new FormControl('', {
      validators: [Validators.maxLength(80)],
    }),
    serviceIds: new FormControl<string[]>([], {
      validators: [Validators.required],
    }),
  });

  private schedule: WeeklySchedule | null = null;

  constructor() {
    void loadCountries().then((list) => this.countries.set(list));
  }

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
    const v = this.form.getRawValue();
    if (!v.email || !v.serviceIds?.length) return;
    const rawPhone = (v.phone ?? '').trim();
    const phone = rawPhone.startsWith('+') ? rawPhone : `+${this.phoneCode()}${rawPhone}`;

    this.submitting.set(true);
    const done = async (password?: string): Promise<void> => {
      this.submitting.set(false);
      if (password) {
        this.temporaryPassword.set(password);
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
    };
    const failed = async (): Promise<void> => {
      this.submitting.set(false);
      const { default: Swal } = await import('sweetalert2');
      await Swal.fire({
        icon: 'error',
        title: this.translate.instant(this.isCreate ? 'owner.create_error' : 'owner.invite_error'),
        confirmButtonText: this.translate.instant('common.close'),
        customClass: { popup: 'ry-swal' },
      });
    };

    if (this.isCreate) {
      this.platform
        .createProfessional(this.data.tenantId, {
          name: v.name!,
          lastName: v.lastName!,
          email: v.email,
          phone,
          title: v.title || undefined,
          serviceIds: v.serviceIds,
          weeklySchedule: this.schedule ?? undefined,
        })
        .subscribe({
          next: (result) => void done(result.temporaryPassword),
          error: () => void failed(),
        });
    } else {
      this.platform
        .inviteProfessional(this.data.tenantId, {
          email: v.email,
          title: v.title || undefined,
          serviceIds: v.serviceIds,
          weeklySchedule: this.schedule ?? undefined,
        })
        .subscribe({ next: () => void done(), error: () => void failed() });
    }
  }
}
