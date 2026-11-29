import { ChangeDetectionStrategy, Component, computed, inject, OnInit, PLATFORM_ID, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatStepperModule } from '@angular/material/stepper';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBarModule, MatSnackBar } from '@angular/material/snack-bar';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../../../core/auth/auth.service';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { PlatformService, TENANT_CATEGORIES, TenantCategoryId } from '../../services/platform.service';
import { compressLogoFile, isSupportedLogoFile, logoErrorKind } from '../../../../shared/utils/image-compression';
import { filterCities, sanitizePhone } from '../../../../shared/utils/form-inputs';
import { inappropriateTextValidator } from '../../../../shared/utils/text-validation';
import { parseSetupError } from './business-setup-errors';

export const OWNER_TENANT_KEY = 'reserwaya.ownerTenant';

@Component({
  selector: 'app-business-setup-page',
  imports: [
    ReactiveFormsModule,
    MatStepperModule,
    MatButtonModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatAutocompleteModule,
    MatCheckboxModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    RouterLink,
    TranslatePipe,
  ],
  template: `
    <div class="setup">
      <div class="setup__head">
        <h1>{{ 'onboarding.title' | translate }}</h1>
        <p>{{ 'onboarding.subtitle' | translate }}</p>
      </div>

      @if (!auth.isAuthenticated()) {
        <div class="setup__auth">
          <mat-icon>lock_outline</mat-icon>
          <p>{{ 'onboarding.auth_required' | translate }}</p>
          <p class="setup__auth-note">{{ 'onboarding.auth_note' | translate }}</p>
          <button mat-flat-button (click)="login()">
            {{ 'common.login' | translate }}
          </button>
        </div>
      } @else {
        <mat-stepper linear #stepper="matStepper">
          <mat-step [stepControl]="form">
            <ng-template matStepLabel>{{ 'onboarding.step_business' | translate }}</ng-template>

            <form [formGroup]="form" class="setup__form">
              <mat-form-field appearance="outline">
                <mat-label>{{ 'onboarding.biz_name' | translate }}</mat-label>
                <input matInput formControlName="name" (blur)="generateSlug()" />
              </mat-form-field>
              @if (serverField('name'); as message) {
                <p class="setup__error">{{ message }}</p>
              }

              <mat-form-field appearance="outline">
                <mat-label>{{ 'onboarding.biz_category' | translate }}</mat-label>
                <mat-select formControlName="category">
                  @for (c of categories; track c.id) {
                    <mat-option [value]="c.id">{{ c.labelKey | translate }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>{{ 'onboarding.biz_slug' | translate }}</mat-label>
                <input matInput formControlName="slug"
                  placeholder="mi-negocio" />
                <mat-hint>{{ 'onboarding.biz_slug_hint' | translate }}</mat-hint>
              </mat-form-field>
              @if (serverField('slug'); as message) {
                <p class="setup__error">{{ message }}</p>
              }

              <mat-form-field appearance="outline">
                <mat-label>{{ 'onboarding.biz_tagline' | translate }}</mat-label>
                <input matInput formControlName="tagline" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>{{ 'onboarding.biz_description' | translate }}</mat-label>
                <textarea matInput formControlName="description" rows="3"></textarea>
              </mat-form-field>

              <div class="setup__logo">
                <label>{{ 'dashboard.branding_logo_title' | translate }}</label>
                @if (logoDataUrl(); as url) {
                  <img [src]="url" alt="logo" class="setup__logo-preview" />
                }
                <p class="setup__logo-hint">{{ 'dashboard.branding_logo_hint' | translate }}</p>
                <input type="file" accept="image/png,image/jpeg,image/webp" (change)="onLogoSelected($event)" [disabled]="uploadingLogo()" />
              </div>

              <mat-form-field appearance="outline">
                <mat-label>{{ 'onboarding.biz_country' | translate }}</mat-label>
                <mat-select formControlName="country">
                  @for (country of countries(); track country.code) {
                    <mat-option [value]="country.code">{{ country.name }}</mat-option>
                  }
                </mat-select>
                <mat-hint>{{ 'onboarding.biz_country_hint' | translate }}</mat-hint>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>{{ 'onboarding.biz_city' | translate }}</mat-label>
                <input
                  matInput
                  formControlName="city"
                  [matAutocomplete]="cityAutocomplete"
                  (input)="onCityInput($event)"
                />
                <mat-autocomplete #cityAutocomplete="matAutocomplete">
                  @for (city of filteredCities(); track city) {
                    <mat-option [value]="city">{{ city }}</mat-option>
                  }
                </mat-autocomplete>
                @if (!cities().length) {
                  <mat-hint>{{ 'onboarding.biz_city_empty' | translate }}</mat-hint>
                }
              </mat-form-field>

              <div class="setup__row">
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'onboarding.biz_phone' | translate }}</mat-label>
                  <input
                    matInput
                    formControlName="phone"
                    inputmode="tel"
                    placeholder="+57 300 000 0000"
                    (input)="onPhoneInput($event)"
                  />
                  @if (form.controls.phone.hasError('pattern')) {
                    <mat-error>{{ 'onboarding.biz_phone_invalid' | translate }}</mat-error>
                  }
                </mat-form-field>
                @if (serverField('phone'); as message) {
                  <p class="setup__error">{{ message }}</p>
                }
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'onboarding.biz_currency' | translate }}</mat-label>
                  <mat-select formControlName="currency">
                    <mat-option value="COP">COP</mat-option>
                    <mat-option value="USD">USD</mat-option>
                  </mat-select>
                </mat-form-field>
              </div>

              <mat-form-field appearance="outline">
                <mat-label>{{ 'onboarding.biz_address' | translate }}</mat-label>
                <input matInput formControlName="address" />
              </mat-form-field>

              @if (
                form.controls.name.hasError('inappropriateText') ||
                form.controls.tagline.hasError('inappropriateText') ||
                form.controls.description.hasError('inappropriateText') ||
                form.controls.address.hasError('inappropriateText')
              ) {
                <p class="setup__error">{{ 'onboarding.biz_inappropriate' | translate }}</p>
              }

              <div class="setup__legal">
                <mat-checkbox formControlName="acceptPrivacy">
                  {{ 'onboarding.accept_privacy' | translate }}
                </mat-checkbox>
                <a routerLink="/privacidad" target="_blank" rel="noopener noreferrer">
                  {{ 'onboarding.privacy_link' | translate }}
                </a>
                <mat-checkbox formControlName="acceptTerms">
                  {{ 'onboarding.accept_terms' | translate }}
                </mat-checkbox>
                <a routerLink="/terminos" target="_blank" rel="noopener noreferrer">
                  {{ 'onboarding.terms_link' | translate }}
                </a>
                @if (
                  form.controls.acceptPrivacy.invalid || form.controls.acceptTerms.invalid
                ) {
                  <p class="setup__error">{{ 'onboarding.accept_required' | translate }}</p>
                }
              </div>
            </form>

            @if (submitError(); as message) {
              <p class="setup__error setup__error--submit">{{ message }}</p>
            }

            <div class="setup__nav">
              <button mat-flat-button matStepperNext [disabled]="form.invalid">
                {{ 'common.next' | translate }}
              </button>
            </div>
          </mat-step>

          <mat-step>
            <ng-template matStepLabel>{{ 'onboarding.step_confirm' | translate }}</ng-template>

            <div class="setup__summary">
              @if (logoDataUrl(); as logoUrl) {
                <img [src]="logoUrl" alt="logo" class="setup__summary-logo" />
              }
              <h2>{{ form.value.name }}</h2>
              <p class="setup__summary-slug">reserwaya.com/{{ form.value.slug }}</p>
              <p>{{ form.value.tagline }}</p>
              <p class="setup__summary-meta">
                {{ form.value.country }} · {{ form.value.currency }}
                @if (form.value.phone) {
                  · {{ form.value.phone }}
                }
              </p>
              <p class="setup__summary-meta">
                {{ 'onboarding.plan_basico_note' | translate }}
              </p>
            </div>

            <div class="setup__nav setup__nav--space">
              <button mat-stroked-button matStepperPrevious>{{ 'common.back' | translate }}</button>
              <button
                mat-flat-button
                [disabled]="submitting()"
                (click)="submit()"
              >
                @if (submitting()) {
                  <mat-spinner diameter="20" />
                } @else {
                  {{ 'onboarding.create' | translate }}
                }
              </button>
            </div>
          </mat-step>
        </mat-stepper>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      padding: 48px 20px;
    }
    .setup {
      max-width: 680px;
      margin: 0 auto;
    }
    .setup__head {
      margin-bottom: 28px;
    }
    .setup__head h1 {
      font-size: 1.8rem;
      letter-spacing: -0.02em;
      margin: 0 0 6px;
    }
    .setup__head p {
      color: var(--mat-sys-on-surface-variant);
      margin: 0;
    }
    .setup__auth {
      text-align: center;
      padding: 48px 24px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 20px;
      background: var(--mat-sys-surface-container-lowest);
    }
    .setup__auth mat-icon {
      font-size: 42px;
      width: 42px;
      height: 42px;
      color: var(--mat-sys-primary);
    }
    .setup__auth-note {
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
      margin-bottom: 20px;
    }
    .setup__form {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 16px;
    }
    .setup__row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
    }
    .setup__grow {
      grid-column: 1 / -1;
    }
    .setup__error {
      color: var(--mat-sys-error);
      font-size: 13px;
      margin: 0;
    }
    .setup__error--submit {
      margin: 12px 0 0;
      font-size: 14px;
    }
    .setup__legal {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 6px;
      margin-top: 12px;
    }
    .setup__legal a {
      color: var(--mat-sys-primary);
      font-size: 13px;
      margin-left: 26px;
    }
    .setup__nav {
      display: flex;
      justify-content: flex-end;
      padding: 20px 0 8px;
    }
    .setup__nav--space {
      justify-content: space-between;
      align-items: center;
    }
    .setup__nav button[mat-flat-button][disabled] mat-spinner {
      color: inherit;
    }
    .setup__logo-hint {
      color: var(--mat-sys-on-surface-variant);
      font-size: 12px;
      margin: 4px 0 0;
    }
    .setup__summary-logo {
      width: 64px;
      height: 64px;
      object-fit: contain;
      margin-bottom: 12px;
    }
    .setup__summary {
      margin: 20px 0;
      padding: 24px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 16px;
      background: var(--mat-sys-surface-container-lowest);
    }
    .setup__summary h2 {
      margin: 0 0 4px;
    }
    .setup__summary-slug {
      color: var(--mat-sys-primary);
      font-weight: 600;
    }
    .setup__summary-meta {
      color: var(--mat-sys-on-surface-variant);
      font-size: 14px;
    }
    @media (max-width: 560px) {
      .setup__row {
        grid-template-columns: 1fr;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BusinessSetupPage {
  protected readonly auth = inject(AuthService);
  private readonly platform = inject(PlatformService);
  private readonly dashboard = inject(DashboardService);
  private readonly router = inject(Router);
  private readonly snackbar = inject(MatSnackBar);
  private readonly translate = inject(TranslateService);

  protected readonly submitting = signal(false);
  protected readonly serverFields = signal<Record<string, string>>({});
  protected readonly submitError = signal<string | null>(null);
  protected readonly categories = TENANT_CATEGORIES;
  private readonly platformId = inject(PLATFORM_ID);
  protected readonly logoDataUrl = signal<string | null>(null);
  protected readonly uploadingLogo = signal(false);

  protected readonly countries = signal<Array<{ code: string; name: string }>>([]);
  protected readonly cities = signal<string[]>([]);
  protected readonly cityQuery = signal('');
  protected readonly filteredCities = computed(() => filterCities(this.cities(), this.cityQuery()));
  protected readonly loadingCities = signal(false);

  private async loadCities(country: string | null): Promise<void> {
    if (!isPlatformBrowser(this.platformId) || !country) {
      this.cities.set([]);
      return;
    }
    this.loadingCities.set(true);
    try {
      const { City } = await import('country-state-city');
      const list = City.getCitiesOfCountry(country)?.map((c) => c.name) ?? [];
      this.cities.set(Array.from(new Set(list)).sort((a, b) => a.localeCompare(b)));
    } finally {
      this.loadingCities.set(false);
    }
  }

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      validators: [Validators.required, Validators.minLength(2), inappropriateTextValidator],
    }),
    category: new FormControl<TenantCategoryId | null>(null),
    slug: new FormControl('', {
      validators: [Validators.required, Validators.pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)],
    }),
    tagline: new FormControl('', { validators: [inappropriateTextValidator] }),
    description: new FormControl('', { validators: [inappropriateTextValidator] }),
    country: new FormControl('', { validators: [Validators.required] }),
    city: new FormControl('', { validators: [Validators.required] }),
    currency: new FormControl<'COP' | 'USD'>('COP'),
    phone: new FormControl('', { validators: [Validators.pattern(/^\+?[0-9\s()\-]*$/)] }),
    address: new FormControl('', { validators: [inappropriateTextValidator] }),
    acceptPrivacy: new FormControl(false, { validators: [Validators.requiredTrue] }),
    acceptTerms: new FormControl(false, { validators: [Validators.requiredTrue] }),
  });

  protected serverField(name: string): string | null {
    return this.serverFields()[name] ?? null;
  }

  protected login(): void {
    void this.auth.login().subscribe((ok) => {
      if (ok) void this.router.navigateByUrl('/crear-negocio');
    });
  }

  protected generateSlug(): void {
    const name = (this.form.value.name ?? '').trim().toLowerCase();
    if (name && !this.form.value.slug) {
      const slug = name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      this.form.patchValue({ slug });
    }
  }

  protected onCityInput(event: Event): void {
    this.cityQuery.set((event.target as HTMLInputElement).value);
  }

  protected onPhoneInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const clean = sanitizePhone(input.value);
    if (clean !== input.value) {
      input.value = clean;
      this.form.controls.phone.setValue(clean, { emitEvent: false });
    }
  }

  protected async onLogoSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!isSupportedLogoFile(file)) {
      this.snackbar.open(this.translate.instant('dashboard.branding_logo_error_type'), undefined, { duration: 3000 });
      return;
    }
    this.uploadingLogo.set(true);
    try {
      const dataUrl = await compressLogoFile(file);
      this.logoDataUrl.set(dataUrl);
    } catch (error) {
      this.snackbar.open(
        this.translate.instant(`dashboard.branding_logo_error_${logoErrorKind(error)}`),
        undefined,
        { duration: 3000 },
      );
    } finally {
      this.uploadingLogo.set(false);
    }
  }

  async ngOnInit(): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) return;
    const { Country } = await import('country-state-city');
    this.countries.set(
      Country.getAllCountries()
        .map((c) => ({ code: c.isoCode, name: c.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    );
    this.form.controls.country.valueChanges.subscribe((country) => {
      void this.loadCities(country);
      this.form.patchValue({ city: '' });
      this.cityQuery.set('');
    });
  }

  protected submit(): void {
    const v = this.form.value;
    if (this.form.invalid || !v.name || !v.slug) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.serverFields.set({});
    this.submitError.set(null);
    this.platform
      .onboardTenant({
        slug: v.slug,
        name: v.name,
        category: v.category ?? undefined,
        tagline: v.tagline || undefined,
        description: v.description || undefined,
        country: v.country || undefined,
        city: v.city || undefined,
        currency: v.currency ?? 'COP',
        phone: v.phone || undefined,
        address: v.address || undefined,
        legal: { privacy: true, terms: true, version: '2026-11-29' },
      })
      .subscribe({
        next: (result) => {
          this.submitting.set(false);
          this.dashboard.invalidateTenants();
          localStorage.setItem(OWNER_TENANT_KEY, result.tenant.tenantId);
          const finish = async (logoWarning?: string) => {
            const { default: Swal } = await import('sweetalert2');
            const answer = await Swal.fire({
              icon: logoWarning ? 'warning' : 'success',
              title: this.translate.instant(
                logoWarning ? 'onboarding.logo_upload_failed' : 'onboarding.created_title',
              ),
              text: [result.confirmation.message, logoWarning].filter(Boolean).join(' '),
              footer: this.translate.instant('onboarding.go_business_text'),
              showCancelButton: true,
              confirmButtonText: this.translate.instant('onboarding.go_business_confirm'),
              cancelButtonText: this.translate.instant('onboarding.go_business_cancel'),
              customClass: { popup: 'ry-swal' },
            });
            const slug = result.tenant.slug;
            void this.router.navigateByUrl(answer.isConfirmed ? `/${slug}` : '/app');
          };
          const logo = this.logoDataUrl();
          if (logo) {
            this.dashboard.uploadOwnerLogo(result.tenant.tenantId, logo, (result.tenant as { version?: number }).version ?? 1).subscribe({
              next: () => void finish(),
              error: (err) => {
                const detail = (err as { error?: { error?: { message?: string } } })?.error?.error?.message;
                const base = this.translate.instant('onboarding.logo_upload_failed');
                void finish(detail ? `${base} ${detail}` : base);
              },
            });
          } else {
            void finish();
          }
        },
        error: async (err) => {
          this.submitting.set(false);
          const parsed = parseSetupError(err, (key) => this.translate.instant(key));
          const message =
            err?.status === 401 || parsed.message === 'onboarding.auth_expired'
              ? this.translate.instant('onboarding.auth_expired')
              : parsed.message;
          this.serverFields.set(parsed.fields);
          this.submitError.set(message);
          const { default: Swal } = await import('sweetalert2');
          await Swal.fire({
            icon: 'error',
            title: this.translate.instant('onboarding.create_error_title'),
            text: message,
            confirmButtonText: this.translate.instant('common.close'),
            customClass: { popup: 'ry-swal' },
          });
        },
      });
  }
}