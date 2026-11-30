import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ApiService } from '../../../../core/http/api.service';

type Country = { isoCode: string; name: string; phonecode: string; flag: string };

@Component({
  selector: 'app-password-reset-page',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    TranslatePipe,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <section class="reset">
      <mat-card class="reset__card">
        <h1>{{ 'auth.reset.title' | translate }}</h1>

        @if (step() === 'phone') {
          <p>{{ 'auth.reset.subtitle' | translate }}</p>
          <form (submit)="$event.preventDefault(); requestCode()">
            <div class="reset__row">
              <mat-form-field appearance="outline">
                <mat-label>{{ 'auth.reset.country_label' | translate }}</mat-label>
                <mat-select [value]="phoneCountry()" (selectionChange)="phoneCountry.set($event.value)">
                  @for (country of countries(); track country.isoCode) {
                    <mat-option [value]="country.isoCode">{{ country.flag }} +{{ country.phonecode }} {{ country.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>{{ 'auth.reset.phone_label' | translate }}</mat-label>
                <input
                  matInput
                  type="tel"
                  inputmode="numeric"
                  autocomplete="tel-national"
                  [formControl]="phone"
                  (input)="onPhoneInput($event)"
                />
                <mat-hint>{{ 'auth.reset.phone_hint' | translate }}</mat-hint>
              </mat-form-field>
            </div>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'auth.reset.captcha_label' | translate }}</mat-label>
              <input matInput inputmode="numeric" maxlength="2" [formControl]="captcha" autocomplete="off" />
              <mat-hint>{{ 'auth.reset.captcha_question' | translate: { a: captchaA(), b: captchaB() } }}</mat-hint>
            </mat-form-field>
            <button mat-flat-button color="primary" type="submit" [disabled]="submitting()">
              {{ (submitting() ? 'auth.reset.sending' : 'auth.reset.send') | translate }}
            </button>
          </form>
        }

        @if (step() === 'code') {
          <p>{{ 'auth.reset.code_text' | translate }}</p>
          <form (submit)="$event.preventDefault(); verifyCode()">
            <mat-form-field appearance="outline">
              <mat-label>{{ 'auth.reset.code_label' | translate }}</mat-label>
              <input matInput inputmode="numeric" maxlength="6" [formControl]="code" autocomplete="one-time-code" />
              <mat-hint>{{ 'auth.reset.code_hint' | translate }}</mat-hint>
            </mat-form-field>
            <div class="reset__actions">
              <button mat-flat-button color="primary" type="submit" [disabled]="submitting()">
                {{ 'auth.reset.verify' | translate }}
              </button>
              <button mat-button type="button" [disabled]="submitting()" (click)="requestCode()">
                {{ 'auth.reset.resend' | translate }}
              </button>
            </div>
          </form>
        }

        @if (step() === 'password') {
          <p>{{ 'auth.reset.password_text' | translate }}</p>
          <form (submit)="$event.preventDefault(); confirm()">
            <mat-form-field appearance="outline">
              <mat-label>{{ 'auth.reset.password_label' | translate }}</mat-label>
              <input matInput type="password" [formControl]="password" autocomplete="new-password" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'auth.reset.confirm_label' | translate }}</mat-label>
              <input matInput type="password" [formControl]="confirmPassword" autocomplete="new-password" />
            </mat-form-field>
            <button mat-flat-button color="primary" type="submit" [disabled]="submitting()">
              {{ (submitting() ? 'auth.reset.saving' : 'auth.reset.save') | translate }}
            </button>
          </form>
        }

        @if (step() === 'done') {
          <h2>{{ 'auth.reset.done_title' | translate }}</h2>
          <p>{{ 'auth.reset.done_text' | translate }}</p>
          <a mat-flat-button color="primary" routerLink="/">{{ 'auth.reset.back_home' | translate }}</a>
        }
      </mat-card>
    </section>
  `,
  styles: `
    .reset {
      display: flex;
      justify-content: center;
      padding: 48px 20px;
    }
    .reset__card {
      width: min(100%, 460px);
      padding: 28px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 24px;
    }
    h2 {
      margin: 0 0 8px;
      font-size: 20px;
    }
    p {
      color: var(--mat-sys-on-surface-variant);
    }
    form {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-top: 16px;
    }
    mat-form-field {
      width: 100%;
    }
    .reset__row {
      display: flex;
      gap: 12px;
    }
    .reset__row mat-form-field {
      flex: 1 1 0;
      min-width: 0;
    }
    .reset__row mat-form-field:first-child {
      flex: 0 0 150px;
    }
    @media (max-width: 480px) {
      .reset__row {
        flex-direction: column;
        gap: 0;
      }
      .reset__row mat-form-field:first-child {
        flex-basis: auto;
      }
    }
    .reset__actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PasswordResetPage {
  private readonly api = inject(ApiService);
  private readonly translate = inject(TranslateService);

  protected readonly step = signal<'phone' | 'code' | 'password' | 'done'>('phone');
  protected readonly submitting = signal(false);
  protected readonly phoneCountry = signal('CO');
  protected readonly countries = signal<Country[]>([]);
  protected readonly dialCode = computed(
    () => this.countries().find((c) => c.isoCode === this.phoneCountry())?.phonecode ?? '57',
  );
  protected readonly captchaA = signal(0);
  protected readonly captchaB = signal(0);

  constructor() {
    this.generateCaptcha();
    void this.loadCountries();
  }

  protected readonly phone = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(/^\d{7,15}$/)],
  });
  protected readonly captcha = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(/^\d{1,2}$/)],
  });
  protected readonly code = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(/^\d{6}$/)],
  });
  protected readonly password = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.minLength(8), Validators.maxLength(72)],
  });
  protected readonly confirmPassword = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required],
  });

  protected onPhoneInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '');
    if (digits !== this.phone.value) this.phone.setValue(digits);
    input.value = digits;
  }

  private phoneE164(): string {
    return `+${this.dialCode()}${this.phone.value}`;
  }

  private generateCaptcha(): void {
    this.captchaA.set(Math.floor(Math.random() * 9) + 1);
    this.captchaB.set(Math.floor(Math.random() * 9) + 1);
    this.captcha.setValue('');
  }

  private async loadCountries(): Promise<void> {
    try {
      const csc = await import('country-state-city');
      this.countries.set(
        csc.Country.getAllCountries()
          .map((c: any) => ({
            isoCode: c.isoCode,
            name: c.name,
            phonecode: String(c.phonecode ?? ''),
            flag: c.flag ?? '',
          }))
          .sort((a: any, b: any) => a.name.localeCompare(b.name, 'es')),
      );
    } catch {
      this.countries.set([{ isoCode: 'CO', name: 'Colombia', phonecode: '57', flag: '' }]);
    }
  }

  protected requestCode(): void {
    if (this.phone.invalid) {
      this.phone.markAsTouched();
      return;
    }
    if (this.step() === 'phone' && Number(this.captcha.value) !== this.captchaA() + this.captchaB()) {
      this.captcha.markAsTouched();
      void this.showMessage('auth.reset.error_captcha');
      this.generateCaptcha();
      return;
    }
    this.submitting.set(true);
    this.api
      .post<{ ok: true; retryAfterSeconds: number }>('/public/auth/password-reset/request', {
        phone: this.phoneE164(),
      })
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.generateCaptcha();
          this.step.set('code');
        },
        error: (err: unknown) => {
          this.submitting.set(false);
          void this.showError(err);
        },
      });
  }

  protected verifyCode(): void {
    if (this.code.invalid) {
      this.code.markAsTouched();
      return;
    }
    this.submitting.set(true);
    this.api
      .post<{ ok: true }>('/public/auth/password-reset/verify', {
        phone: this.phoneE164(),
        code: this.code.value.trim(),
      })
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.step.set('password');
        },
        error: (err: unknown) => {
          this.submitting.set(false);
          void this.showError(err);
        },
      });
  }

  protected confirm(): void {
    if (this.password.invalid || this.confirmPassword.invalid) {
      this.password.markAsTouched();
      this.confirmPassword.markAsTouched();
      return;
    }
    const password = this.password.value;
    if (password !== this.confirmPassword.value) {
      void this.showMessage('auth.reset.error_mismatch');
      return;
    }
    if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      void this.showMessage('auth.reset.error_password');
      return;
    }
    this.submitting.set(true);
    this.api
      .post<{ ok: true }>('/public/auth/password-reset/confirm', {
        phone: this.phoneE164(),
        code: this.code.value.trim(),
        password,
        confirmPassword: this.confirmPassword.value,
      })
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.step.set('done');
        },
        error: (err: unknown) => {
          this.submitting.set(false);
          void this.showError(err);
        },
      });
  }

  private async showError(err: unknown): Promise<void> {
    const error = (err as { error?: { error?: { code?: string; details?: { code?: string } } } })
      .error?.error;
    const code = String(error?.details?.code ?? error?.code ?? 'UNKNOWN');
    const key =
      code === 'PASSWORD_REUSED'
        ? 'auth.reset.error_password_reused'
        : code === 'PASSWORD_REJECTED'
          ? 'auth.reset.error_password'
          : code === 'CODE_RATE_LIMITED'
            ? 'auth.reset.error_rate_limited'
            : code === 'INVALID_CODE'
              ? 'auth.reset.error_invalid_code'
              : code === 'CODE_EXPIRED'
                ? 'auth.reset.error_expired'
                : code === 'TOO_MANY_ATTEMPTS'
                  ? 'auth.reset.error_attempts'
                  : code === 'VALIDATION_ERROR'
                    ? 'auth.reset.error_password'
                    : 'auth.reset.error_generic';
    await this.showMessage(key);
  }

  private async showMessage(key: string): Promise<void> {
    const { default: Swal } = await import('sweetalert2');
    await Swal.fire({
      icon: 'error',
      title: this.translate.instant('auth.reset.error_title'),
      text: this.translate.instant(key),
      confirmButtonText: this.translate.instant('common.close'),
      customClass: { popup: 'ry-swal' },
    });
  }
}
