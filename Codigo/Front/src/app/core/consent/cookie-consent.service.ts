import { Injectable, signal } from '@angular/core';

export const CONSENT_LEVELS = ['necessary', 'preferences', 'analytics', 'advertising'] as const;
export type ConsentLevel = (typeof CONSENT_LEVELS)[number];

export interface CookieConsentState {
  level: ConsentLevel;
  preferences: boolean;
  analytics: boolean;
  advertising: boolean;
  updatedAt: string;
  version: 1;
}

const STORAGE_KEY = 'reserwaya.cookie-consent';

/** Consentimiento escalonado: cada nivel habilita todos los anteriores. */
@Injectable({ providedIn: 'root' })
export class CookieConsentService {
  private readonly current = signal<CookieConsentState | null>(null);
  readonly state = this.current.asReadonly();

  load(): void {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;

    try {
      const stored = JSON.parse(raw) as Partial<CookieConsentState>;
      if (!CONSENT_LEVELS.includes(stored.level as ConsentLevel)) return;
      this.current.set(this.build(stored.level as ConsentLevel, stored.updatedAt));
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  accept(level: ConsentLevel): void {
    const next = this.build(level);
    this.current.set(next);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  }

  /** Vuelve a mostrar el banner para que el usuario cambie su elección. */
  reopen(): void {
    this.current.set(null);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  private build(level: ConsentLevel, updatedAt?: string): CookieConsentState {
    const index = CONSENT_LEVELS.indexOf(level);
    return {
      level,
      preferences: index >= 1,
      analytics: index >= 2,
      advertising: index >= 3,
      updatedAt: typeof updatedAt === 'string' ? updatedAt : new Date().toISOString(),
      version: 1,
    };
  }
}
