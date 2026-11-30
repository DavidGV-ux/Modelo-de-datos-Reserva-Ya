import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { DashboardService } from '../../../dashboard/services/dashboard.service';
import { BookingService } from '../../../../features/public-portal/services/booking.service';
import { ApiService } from '../../../../core/http/api.service';
import { BackendTenant, TenantMembership } from '../../../../core/http/api-mappers';
import { Appointment } from '../../../../shared/models/domain.model';
import { MoneyPipe } from '../../../../shared/pipes/money.pipe';

const TERMINAL = ['cancelled', 'expired', 'completed', 'no_show', 'needs_reassignment'];
const ALLOWED_EVIDENCE = ['application/pdf', 'image/png', 'image/jpeg'];
const MAX_FILES = 5;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

@Component({
  selector: 'app-client-my-appointments',
  imports: [MatCardModule, MatIconModule, MatButtonModule, MatSnackBarModule, TranslatePipe, MoneyPipe],
  template: `
    <div class="appointments">
      <div class="appointments__head">
        <h1>{{ 'dashboard.my_appointments' | translate }}</h1>
        <p>{{ 'dashboard.my_appointments_hint' | translate }}</p>
        <div class="appointments__tabs">
          <button mat-button [class.appointments__tab--active]="!showHistory()" (click)="showHistory.set(false)">
            {{ 'refunds.upcoming' | translate }}
          </button>
          <button mat-button [class.appointments__tab--active]="showHistory()" (click)="showHistory.set(true)">
            {{ 'refunds.history' | translate }}
          </button>
        </div>
      </div>

      <div class="appointments__list">
        @for (appointment of visible(); track appointment.id) {
          <mat-card class="appointment">
            <div class="appointment__main">
              <h3>{{ appointment.serviceSnapshot.name }}</h3>
              <div class="appointment__meta">
                @if (businessName(appointment.tenantId); as biz) {
                  <span>
                    <mat-icon>storefront</mat-icon>
                    {{ biz }}
                  </span>
                }
                <span>
                  <mat-icon>calendar_today</mat-icon>
                  {{ date(appointment.startTime) }}
                </span>
                <span>
                  <mat-icon>schedule</mat-icon>
                  {{ time(appointment.startTime) }} – {{ time(appointment.endTime) }}
                </span>
              </div>
              <div class="appointment__states">
                <span class="appointment__status">
                  {{ 'history.status_' + appointment.status | translate }}
                </span>
                <span class="appointment__pay appointment__pay--{{ appointment.paymentStatus }}">
                  {{ 'history.pay_' + appointment.paymentStatus | translate }}
                </span>
                @if (appointment.paymentReference) {
                  <span class="appointment__ref">
                    <mat-icon>receipt_long</mat-icon>
                    {{ appointment.paymentReference }}
                  </span>
                }
              </div>
            </div>
            <div class="appointment__side">
              <strong>{{ appointment.serviceSnapshot.price | appMoney: appointment.serviceSnapshot.currency }}</strong>
              @if (canCancel(appointment)) {
                <button mat-stroked-button color="warn" (click)="cancel(appointment)">
                  {{ 'dashboard.cancel' | translate }}
                </button>
              }
              @if (canRequestRefund(appointment)) {
                <button mat-stroked-button (click)="openForm(appointment)">
                  {{ 'refunds.request' | translate }}
                </button>
              }
            </div>
          </mat-card>

          @if (selectedId() === appointment.id && canRequestRefund(appointment)) {
            <mat-card class="refund-form">
              <h3>{{ 'refunds.form_title' | translate }}</h3>
              <p class="refund-form__hint">{{ 'refunds.form_hint' | translate }}</p>
              <div class="refund-form__categories">
                @if (canCancel(appointment)) {
                  <button mat-stroked-button (click)="category.set('cancellation')" [class.refund-form__active]="category() === 'cancellation'">
                    {{ 'refunds.category_cancellation' | translate }}
                  </button>
                }
                @if (canRequestStudy(appointment)) {
                  <button mat-stroked-button (click)="category.set('study')" [class.refund-form__active]="category() === 'study'">
                    {{ 'refunds.category_study' | translate }}
                  </button>
                }
              </div>
              <p class="refund-form__sla">{{ 'refunds.sla_' + destination() | translate }}</p>
              <div class="refund-form__destination">
                <label>
                  <input type="radio" name="destination" [checked]="destination() === 'original'" (change)="destination.set('original')" />
                  <span>{{ 'refunds.destination_original' | translate }}</span>
                </label>
                <label>
                  <input type="radio" name="destination" [checked]="destination() === 'bank'" (change)="destination.set('bank')" />
                  <span>{{ 'refunds.destination_bank' | translate }}</span>
                </label>
              </div>
              @if (destination() === 'bank') {
                <div class="refund-form__bank">
                  <label>
                    <span>{{ 'refunds.bank_name' | translate }}</span>
                    <input maxlength="80" [value]="bankName()" (input)="bankName.set(value($event))" />
                  </label>
                  <label>
                    <span>{{ 'refunds.account_number' | translate }}</span>
                    <input maxlength="30" [value]="accountNumber()" (input)="accountNumber.set(value($event))" />
                  </label>
                </div>
              }
              @if (category() === 'study') {
                <p class="refund-form__legal">{{ 'refunds.legal_study' | translate }}</p>
              }
              <label>
                <span>{{ 'refunds.message' | translate }}</span>
                <textarea rows="4" maxlength="2000" [value]="message()" (input)="message.set(value($event))"></textarea>
              </label>
              @if (category() === 'study') {
                <label>
                  <span>{{ 'refunds.evidence' | translate }}</span>
                  <input type="file" multiple accept="application/pdf,image/png,image/jpeg" (change)="onEvidence($event)" />
                </label>
                <ul class="refund-form__files">
                  @for (file of evidence(); track file.name) {
                    <li>{{ file.name }} · {{ file.size }} B</li>
                  }
                </ul>
              }
              <div class="refund-form__actions">
                <button mat-flat-button color="primary" [disabled]="busy()" (click)="submit(appointment)">
                  {{ category() === 'cancellation' ? ('refunds.cancel_and_refund' | translate) : ('refunds.send_review' | translate) }}
                </button>
                <button mat-button (click)="closeForm()">{{ 'common.cancel' | translate }}</button>
              </div>
            </mat-card>
          }
        } @empty {
          <mat-card class="appointments__empty">
            <mat-icon>event_available</mat-icon>
            <p>{{ 'dashboard.my_appointments_empty' | translate }}</p>
            <p class="appointments__empty-hint">{{ 'dashboard.my_appointments_empty_hint' | translate }}</p>
          </mat-card>
        }
      </div>
    </div>
  `,
  styles: `
    .appointments { max-width: 900px; margin: 0 auto; padding: 32px 20px; }
    .appointments__head { margin-bottom: 20px; }
    .appointments__head h1 { margin: 0; letter-spacing: -0.02em; }
    .appointments__head p { margin: 4px 0 0; color: var(--mat-sys-on-surface-variant); }
    .appointments__tabs { display: flex; gap: 8px; margin-top: 12px; }
    .appointments__tab--active { text-decoration: underline; }
    .appointments__list { display: flex; flex-direction: column; gap: 12px; }
    .appointment { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 18px; }
    .appointment__main h3 { margin: 0 0 8px; }
    .appointment__meta { display: flex; flex-wrap: wrap; gap: 14px; color: var(--mat-sys-on-surface-variant); font-size: 13px; }
    .appointment__meta span { display: inline-flex; align-items: center; gap: 4px; }
    .appointment__meta mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .appointment__states { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; align-items: center; }
    .appointment__status, .appointment__pay { display: inline-block; font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 999px; text-transform: uppercase; }
    .appointment__status { background: var(--mat-sys-primary-container); color: var(--mat-sys-on-primary-container); }
    .appointment__pay { background: var(--mat-sys-surface-variant); color: var(--mat-sys-on-surface-variant); }
    .appointment__pay--approved { background: var(--mat-sys-secondary-container); color: var(--mat-sys-on-secondary-container); }
    .appointment__pay--pending { background: var(--mat-sys-tertiary-container); color: var(--mat-sys-on-tertiary-container); }
    .appointment__pay--rejected { background: var(--mat-sys-error-container); color: var(--mat-sys-on-error-container); }
    .appointment__ref { display: inline-flex; align-items: center; gap: 4px; color: var(--mat-sys-on-surface-variant); font-size: 12px; }
    .appointment__ref mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .appointment__side { display: flex; flex-direction: column; align-items: flex-end; gap: 10px; }
    .appointments__empty { padding: 40px; text-align: center; color: var(--mat-sys-on-surface-variant); }
    .appointments__empty-hint { margin: 8px 0 0; font-size: 13px; }
    .refund-form { padding: 18px; display: flex; flex-direction: column; gap: 12px; }
    .refund-form h3 { margin: 0; }
    .refund-form__hint { margin: 0; color: var(--mat-sys-on-surface-variant); font-size: 13px; }
    .refund-form__categories { display: flex; gap: 8px; flex-wrap: wrap; }
    .refund-form__active { outline: 2px solid var(--mat-sys-primary); }
    .refund-form label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--mat-sys-on-surface-variant); }
    .refund-form input, .refund-form textarea { padding: 8px; border: 1px solid var(--mat-sys-outline-variant); border-radius: 8px; background: var(--mat-sys-surface); color: var(--mat-sys-on-surface); font: inherit; }
    .refund-form__sla, .refund-form__legal { margin: 0; font-size: 12px; color: var(--mat-sys-on-surface-variant); }
    .refund-form__destination { display: flex; gap: 18px; flex-wrap: wrap; }
    .refund-form__destination label { flex-direction: row; align-items: center; gap: 6px; font-size: 13px; color: var(--mat-sys-on-surface); }
    .refund-form__bank { display: flex; gap: 12px; flex-wrap: wrap; }
    .refund-form__bank label { flex: 1; min-width: 180px; }
    .refund-form__files { margin: 0; padding-left: 18px; font-size: 12px; }
    .refund-form__actions { display: flex; gap: 8px; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientMyAppointmentsPage implements OnInit {
  private readonly dashboard = inject(DashboardService);
  private readonly booking = inject(BookingService);
  private readonly api = inject(ApiService);
  private readonly memberships = signal<TenantMembership[]>([]);
  private readonly windows = signal<Record<string, number>>({});
  private readonly snackbar = inject(MatSnackBar);
  private readonly translate = inject(TranslateService);

  private readonly appointments = signal<Appointment[]>([]);
  protected readonly all = this.appointments.asReadonly();
  protected readonly showHistory = signal(false);
  protected readonly visible = computed(() =>
    this.showHistory() ? this.all() : this.all().filter((a) => this.isUpcoming(a)),
  );
  protected readonly selectedId = signal<string | null>(null);
  protected readonly category = signal<'cancellation' | 'study'>('study');
  protected readonly destination = signal<'original' | 'bank'>('original');
  protected readonly message = signal('');
  protected readonly bankName = signal('');
  protected readonly accountNumber = signal('');
  protected readonly evidence = signal<File[]>([]);
  protected readonly busy = signal(false);

  ngOnInit(): void {
    this.dashboard.myTenants().subscribe((list) => {
      this.memberships.set(list);
      this.windows.set(Object.fromEntries(list.map((m) => [m.tenantId, 24])));
      for (const m of list) {
        this.api.get<BackendTenant>(`/public/tenants/${encodeURIComponent(m.slug)}`).subscribe({
          next: (t) => this.setWindow(m.tenantId, t.settings?.cancellationToleranceHours),
          error: () => this.setWindow(m.tenantId, undefined),
        });
      }
    });
    this.reload();
  }

  private setWindow(tenantId: string, hours: number | undefined): void {
    this.windows.update((w) => ({ ...w, [tenantId]: hours ?? 24 }));
  }

  private reload(notify = false): void {
    this.dashboard.allAppointments().subscribe({
      next: (list) => {
        this.appointments.set(list);
        if (notify) {
          void this.translate
            .get('dashboard.cancelled_ok')
            .subscribe((msg) => this.snackbar.open(msg, 'OK', { panelClass: 'app-ok' }));
        }
      },
      error: () => this.appointments.set([]),
    });
  }

  private isUpcoming(appointment: Appointment): boolean {
    return (
      !TERMINAL.includes(appointment.status) && new Date(appointment.startTime).getTime() >= Date.now()
    );
  }

  protected businessName(tenantId: string): string | null {
    return this.memberships().find((m) => m.tenantId === tenantId)?.name ?? null;
  }

  protected canCancel(appointment: Appointment): boolean {
    if (appointment.status !== 'confirmed' || appointment.paymentStatus !== 'approved') return false;
    return (
      new Date(appointment.startTime).getTime() - Date.now() >=
      this.windowHours(appointment.tenantId) * 3_600_000
    );
  }

  protected canRequestRefund(appointment: Appointment): boolean {
    return this.canCancel(appointment) || this.canRequestStudy(appointment);
  }

  /** Estudio: cuando ya no aplica cancelar o cuando la cita ya ocurrió/perdió. */
  protected canRequestStudy(appointment: Appointment): boolean {
    if (appointment.paymentStatus !== 'approved') return false;
    if (appointment.status === 'cancelled' || appointment.status === 'needs_reassignment') return false;
    if (['no_show', 'expired', 'completed'].includes(appointment.status)) return true;
    return (
      new Date(appointment.startTime).getTime() - Date.now() <
      this.windowHours(appointment.tenantId) * 3_600_000
    );
  }

  private windowHours(tenantId: string): number {
    return this.windows()[tenantId] ?? 24;
  }

  protected cancel(appointment: Appointment): void {
    this.booking.cancel(appointment, 'client').subscribe(() => this.reload(true));
  }

  protected openForm(appointment: Appointment): void {
    this.selectedId.set(appointment.id);
    this.category.set(this.canCancel(appointment) ? 'cancellation' : 'study');
    this.destination.set('original');
    this.message.set('');
    this.bankName.set('');
    this.accountNumber.set('');
    this.evidence.set([]);
  }

  protected closeForm(): void {
    this.selectedId.set(null);
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  protected onEvidence(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    if (files.length > MAX_FILES || files.some((f) => f.size > MAX_FILE_BYTES) ||
      files.some((f) => !ALLOWED_EVIDENCE.includes(f.type)) ||
      files.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL_BYTES) {
      this.snackbar.open(this.translate.instant('refunds.evidence_invalid'), 'OK', { panelClass: 'app-error' });
      input.value = '';
      return;
    }
    this.evidence.set(files);
  }

  protected async submit(appointment: Appointment): Promise<void> {
    const destination = this.destination();
    const bank = destination === 'bank'
      ? { bankName: this.bankName().trim(), accountNumber: this.accountNumber().trim() }
      : undefined;
    const message = this.message().trim();
    if (
      (this.category() === 'study' && message.length < 20) ||
      (destination === 'bank' && (!bank?.bankName || !bank.accountNumber))
    ) {
      this.snackbar.open(this.translate.instant('refunds.form_incomplete'), 'OK', { panelClass: 'app-error' });
      return;
    }

    this.busy.set(true);
    try {
      const request = this.category() === 'cancellation'
        ? { reason: message, destination, bank }
        : {
            message,
            destination,
            bank,
            evidence: await Promise.all(this.evidence().map(toDataUrl)),
          };
      const ok = () => {
        this.closeForm();
        this.reload();
        this.snackbar.open(this.translate.instant('refunds.sent_ok'), 'OK', { panelClass: 'app-ok' });
      };
      const fail = () =>
        this.snackbar.open(this.translate.instant('refunds.sent_error'), 'OK', { panelClass: 'app-error' });
      if (this.category() === 'cancellation') {
        this.dashboard.cancelWithRefund(appointment.tenantId, appointment.id, request).subscribe({ next: ok, error: fail });
      } else {
        this.dashboard.createStudyRefund(appointment.tenantId, appointment.id, request).subscribe({ next: ok, error: fail });
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected date(iso: string): string {
    return new Intl.DateTimeFormat(this.locale(), { dateStyle: 'medium' }).format(new Date(iso));
  }

  protected time(iso: string): string {
    return new Intl.DateTimeFormat(this.locale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  }

  private locale(): string {
    return this.translate.getCurrentLang() === 'en' ? 'en-US' : 'es-CO';
  }
}

function toDataUrl(file: File): Promise<{ name: string; contentType: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({ name: file.name, contentType: file.type, dataUrl: String(reader.result) });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
