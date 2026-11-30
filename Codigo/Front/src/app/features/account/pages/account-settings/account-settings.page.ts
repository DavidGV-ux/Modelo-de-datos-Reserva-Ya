import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../../core/auth/auth.service';
import { USER_ROLES } from '../../../../core/auth/roles';
import { LocaleSwitcher } from '../../../../shared/components/locale-switcher/locale-switcher.component';
import { buildQrDataUrl, buildWhatsappDeepLink } from '../../../../shared/utils/qr-local';
import { PlatformService } from '../../../../features/platform/services/platform.service';

@Component({
  selector: 'app-account-settings-page',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    TranslatePipe,
    LocaleSwitcher,
  ],
  template: `
    <div class="account">
      <header class="account__header">
        <a routerLink="/app" class="account__brand">
          <span class="account__mark">R</span>
          <strong>ReservaYa</strong>
        </a>
        <div class="account__header-actions">
          <app-locale-switcher />
          <a mat-stroked-button routerLink="/app">
            <mat-icon>arrow_back</mat-icon>
            <span>{{ 'account.back' | translate }}</span>
          </a>
        </div>
      </header>

      <main class="account__main">
        <h1>{{ 'account.title' | translate }}</h1>
        <p class="account__subtitle">{{ 'account.subtitle' | translate }}</p>

        @if (verifying()) {
          <mat-card class="account__card">
            <h2>{{ 'account.verify_title' | translate }}</h2>
            <p>{{ 'account.verify_note' | translate }}</p>
            <p class="account__token">{{ verificationToken() }}</p>
            <div class="account__actions">
              <a
                mat-flat-button
                target="_blank"
                rel="noopener noreferrer"
                [href]="whatsappDeepLink()"
                (click)="startPolling()"
              >
                <mat-icon>open_in_new</mat-icon>
                {{ 'account.verify_send' | translate }}
              </a>
              <button mat-stroked-button (click)="resend()" [disabled]="resending()">
                {{ 'account.regenerate' | translate }}
              </button>
            </div>
            <div class="account__qr">
              <a [href]="whatsappDeepLink()" target="_blank" rel="noopener noreferrer" (click)="startPolling()">
                <img [src]="whatsappQr()" [alt]="'auth.register.qr_alt' | translate" />
              </a>
              <p>{{ 'auth.register.qr_hint' | translate }}</p>
            </div>
          </mat-card>
        } @else {
          <mat-card class="account__card">
            <form [formGroup]="form" (ngSubmit)="save()">
              <mat-form-field appearance="outline">
                <mat-label>{{ 'account.name_label' | translate }}</mat-label>
                <input matInput formControlName="name" autocomplete="name" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>{{ 'account.email_label' | translate }}</mat-label>
                <input matInput type="email" formControlName="email" autocomplete="email" />
                @if (form.controls.email.hasError('email')) {
                  <mat-error>{{ 'account.email_invalid' | translate }}</mat-error>
                }
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>{{ 'account.phone_label' | translate }}</mat-label>
                <input matInput formControlName="phone" autocomplete="tel" />
                <mat-hint>{{ 'account.phone_hint' | translate }}</mat-hint>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>{{ 'account.city_label' | translate }}</mat-label>
                <input matInput formControlName="city" autocomplete="address-level2" />
              </mat-form-field>

              <p class="account__note">{{ 'account.phone_change_note' | translate }}</p>

              <button mat-flat-button type="submit" [disabled]="saving()">
                {{ 'account.save' | translate }}
              </button>
            </form>
          </mat-card>
        }
      </main>
    </div>
  `,
  styles: `
    .account {
      min-height: 100vh;
      background: var(--mat-sys-surface-container-low);
    }

    .account__header {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 12px 24px;
      background: var(--mat-sys-surface);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      box-sizing: border-box;
    }

    .account__brand {
      display: flex;
      align-items: center;
      gap: 10px;
      color: inherit;
      text-decoration: none;
    }

    .account__mark {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      display: grid;
      place-items: center;
      font-weight: 700;
    }

    .account__header-actions {
      margin-left: auto;
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .account__main {
      max-width: 640px;
      margin: 0 auto;
      padding: 32px 24px 64px;
    }

    .account__main h1 {
      margin: 0 0 8px;
      font-size: 28px;
    }

    .account__subtitle {
      margin: 0 0 24px;
      color: var(--mat-sys-on-surface-variant);
    }

    .account__card {
      padding: 24px;
    }

    .account__card form {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .account__card h2 {
      margin: 0 0 12px;
      font-size: 20px;
    }

    .account__note {
      color: var(--mat-sys-on-surface-variant);
      font-size: 13px;
      margin: 0;
    }

    .account__token {
      font-family: monospace;
      font-size: 18px;
      letter-spacing: 1px;
      word-break: break-all;
    }

    .account__actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
    }

    .account__qr {
      margin-top: 16px;
      text-align: center;
      color: var(--mat-sys-on-surface-variant);
    }

    .account__qr img {
      width: 180px;
      max-width: 100%;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      padding: 8px;
      background: #fff;
    }

    @media (max-width: 600px) {
      .account__header {
        padding: 12px 16px;
      }
      .account__main {
        padding: 24px 16px 48px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountSettingsPage implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly platform = inject(PlatformService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);
  private readonly snack = inject(MatSnackBar);

  private readonly botPhone = '573123054870';
  private pollInterval: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  protected readonly form = this.fb.nonNullable.group({
    name: [''],
    email: ['', [Validators.required, Validators.email]],
    phone: ['', Validators.required],
    city: [''],
  });
  protected readonly originalPhone = signal('');
  protected readonly phoneVerified = signal(true);
  protected readonly verifyRequested = signal(false);
  protected readonly pendingId = signal('');
  protected readonly verificationToken = signal('');
  protected readonly verifying = signal(false);
  protected readonly saving = signal(false);
  protected readonly resending = signal(false);

  protected readonly whatsappDeepLink = () =>
    buildWhatsappDeepLink(
      this.botPhone,
      this.translate.instant('auth.register.whatsapp_verify_message', {
        code: this.verificationToken(),
      }),
    );
  protected readonly whatsappQr = computed(() => buildQrDataUrl(this.whatsappDeepLink()));

  async ngOnInit(): Promise<void> {
    await this.auth.ready;
    const profile = await firstValueFrom(this.platform.meProfile());
    this.originalPhone.set(profile?.phone ?? '');
    this.phoneVerified.set(profile?.phoneVerified === true);
    this.verifyRequested.set(this.route.snapshot.queryParamMap.get('verify') === '1');
    this.form.patchValue({
      name: profile?.name ?? this.auth.session().name ?? '',
      email: profile?.email ?? this.auth.session().email ?? '',
      phone: profile?.phone ?? '',
      city: profile?.city ?? '',
    });
    // Solo el guardado explícito del diálogo de datos pide el inicio automático.
    // Una navegación normal a /cuenta deja el formulario editable hasta Guardar.
    if (
      this.route.snapshot.queryParamMap.get('autostart') === '1' &&
      profile?.phone &&
      profile.phoneVerified !== true
    ) {
      const started = await firstValueFrom(this.platform.startPhoneChange(profile.phone));
      this.pendingId.set(started.id);
      this.verificationToken.set(started.verificationToken);
      this.verifying.set(true);
      this.startPolling();
    }
  }

  ngOnDestroy(): void {
    this.stopPolling();
  }

  protected async save(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    const value = this.form.getRawValue();
    try {
      const phoneChanged =
        value.phone.replace(/[^0-9]/g, '') !== this.originalPhone().replace(/[^0-9]/g, '');
      if (!phoneChanged) {
        await firstValueFrom(this.platform.saveMeProfile(value));
        if (this.verifyRequested() && !this.phoneVerified() && this.originalPhone()) {
          const started = await firstValueFrom(this.platform.startPhoneChange(this.originalPhone()));
          this.pendingId.set(started.id);
          this.verificationToken.set(started.verificationToken);
          this.verifying.set(true);
          this.startPolling();
          return;
        }
        this.notify('account.saved');
        return;
      }

      // Nombre y correo se guardan de inmediato; el teléfono espera a WhatsApp.
      if (this.originalPhone()) {
        await firstValueFrom(this.platform.saveMeProfile({ ...value, phone: this.originalPhone() }));
      }
      const started = await firstValueFrom(this.platform.startPhoneChange(value.phone));
      this.pendingId.set(started.id);
      this.verificationToken.set(started.verificationToken);
      this.verifying.set(true);
      this.startPolling();
    } catch {
      this.notify('account.error');
    } finally {
      this.saving.set(false);
    }
  }

  protected async resend(): Promise<void> {
    if (!this.pendingId()) return;
    this.resending.set(true);
    try {
      const resent = await firstValueFrom(
        this.platform.resendPhoneChange(this.pendingId(), this.form.controls.phone.value),
      );
      this.verificationToken.set(resent.verificationToken);
      this.notify('account.resend_done');
    } catch {
      this.notify('account.error');
    } finally {
      this.resending.set(false);
    }
  }

  protected startPolling(): void {
    this.stopPolling();
    this.pollInterval = setInterval(() => void this.checkStatus(), 1000);
    void this.checkStatus();
  }

  private async checkStatus(): Promise<void> {
    if (this.polling || !this.pendingId()) return;
    this.polling = true;
    try {
      const status = await firstValueFrom(this.platform.phoneChangeStatus(this.pendingId()));
      if (status.completed) {
        this.stopPolling();
        this.verifying.set(false);
        await this.ngOnInit();
        this.notify('account.phone_verified');
        const isProfessional = this.auth.session().roles.includes(USER_ROLES.PROFESSIONAL);
        await this.router.navigateByUrl(isProfessional ? '/app/professional' : '/app');
      } else if (status.expired || status.codeExpired) {
        this.stopPolling();
        this.notify('account.code_expired');
      }
    } catch {
      this.stopPolling();
      this.notify('account.error');
    } finally {
      this.polling = false;
    }
  }

  private stopPolling(): void {
    if (this.pollInterval !== null) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
  }

  private notify(key: string): void {
    this.snack.open(this.translate.instant(key), undefined, { duration: 4000 });
  }
}
