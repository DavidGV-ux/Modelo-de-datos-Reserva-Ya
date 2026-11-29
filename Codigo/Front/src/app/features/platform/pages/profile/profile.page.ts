import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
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
import { buildWhatsappDeepLink } from '../../../../shared/utils/qr-local';
import { PlatformService } from '../../services/platform.service';

@Component({
  selector: 'app-profile-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    TranslatePipe,
  ],
  template: `
    <section class="profile">
      <header class="profile__head">
        <h1>{{ 'profile.edit_title' | translate }}</h1>
        <p>{{ 'profile.edit_note' | translate }}</p>
      </header>

      @if (verifying()) {
        <mat-card class="profile__card">
          <h2>{{ 'profile.verify_title' | translate }}</h2>
          <p>{{ 'profile.verify_note' | translate }}</p>
          <p class="profile__token">{{ verificationToken() }}</p>
          <div class="profile__actions">
            <a
              mat-flat-button
              target="_blank"
              rel="noopener noreferrer"
              [href]="whatsappDeepLink()"
            >
              <mat-icon>open_in_new</mat-icon>
              {{ 'profile.verify_send' | translate }}
            </a>
            <button mat-stroked-button (click)="resend()" [disabled]="resending()">
              {{ 'profile.resend' | translate }}
            </button>
          </div>
        </mat-card>
      } @else {
        <mat-card class="profile__card">
          <form [formGroup]="form" (ngSubmit)="save()">
            <mat-form-field appearance="outline">
              <mat-label>{{ 'profile.name_label' | translate }}</mat-label>
              <input matInput formControlName="name" autocomplete="name" />
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>{{ 'profile.email_label' | translate }}</mat-label>
              <input matInput type="email" formControlName="email" autocomplete="email" />
              @if (form.controls.email.hasError('email')) {
                <mat-error>{{ 'profile.email_invalid' | translate }}</mat-error>
              }
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>{{ 'profile.phone_label' | translate }}</mat-label>
              <input matInput formControlName="phone" autocomplete="tel" />
              <mat-hint>{{ 'profile.phone_hint' | translate }}</mat-hint>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>{{ 'profile.city_label' | translate }}</mat-label>
              <input matInput formControlName="city" autocomplete="address-level2" />
            </mat-form-field>

            <p class="profile__note">{{ 'profile.phone_change_note' | translate }}</p>

            <button mat-flat-button type="submit" [disabled]="saving()">
              {{ 'profile.save' | translate }}
            </button>
          </form>
        </mat-card>
      }
    </section>
  `,
  styles: `
    .profile__head h1 {
      margin: 0 0 8px;
      font-size: 28px;
    }

    .profile__head p {
      margin: 0 0 24px;
      color: var(--mat-sys-on-surface-variant);
    }

    .profile__card {
      max-width: 560px;
      padding: 24px;
    }

    .profile__card form {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .profile__note {
      color: var(--mat-sys-on-surface-variant);
      font-size: 13px;
      margin: 0;
    }

    .profile__token {
      font-family: monospace;
      font-size: 18px;
      letter-spacing: 1px;
      word-break: break-all;
    }

    .profile__actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilePage implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly platform = inject(PlatformService);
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

  async ngOnInit(): Promise<void> {
    await this.auth.ready;
    const profile = await firstValueFrom(this.platform.meProfile());
    this.originalPhone.set(profile?.phone ?? '');
    this.form.patchValue({
      name: profile?.name ?? this.auth.session().name ?? '',
      email: profile?.email ?? this.auth.session().email ?? '',
      phone: profile?.phone ?? '',
      city: profile?.city ?? '',
    });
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
        this.notify('profile.saved');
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
      this.notify('profile.error');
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
      this.notify('profile.resend_done');
    } catch {
      this.notify('profile.error');
    } finally {
      this.resending.set(false);
    }
  }

  private startPolling(): void {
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
        this.notify('profile.phone_verified');
      } else if (status.expired || status.codeExpired) {
        this.stopPolling();
        this.notify('profile.code_expired');
      }
    } catch {
      this.stopPolling();
      this.notify('profile.error');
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
