import { TestBed } from '@angular/core/testing';
import { CookieConsentService } from './cookie-consent.service';

describe('CookieConsentService', () => {
  let service: CookieConsentService;

  beforeEach(() => {
    localStorage.clear();
    service = TestBed.inject(CookieConsentService);
  });

  it('starts without a decision', () => {
    expect(service.state()).toBeNull();
  });

  it('keeps only necessary storage when that level is chosen', () => {
    service.accept('necessary');

    expect(service.state()).toMatchObject({
      level: 'necessary',
      preferences: false,
      analytics: false,
      advertising: false,
    });
    expect(localStorage.getItem('reserwaya.cookie-consent')).toContain('necessary');
  });

  it('enables every lower level when advertising is accepted', () => {
    service.accept('advertising');

    expect(service.state()).toMatchObject({
      preferences: true,
      analytics: true,
      advertising: true,
    });
  });

  it('restores the stored decision and can reopen the banner', () => {
    service.accept('analytics');
    TestBed.resetTestingModule();
    service = TestBed.inject(CookieConsentService);
    service.load();

    expect(service.state()?.level).toBe('analytics');

    service.reopen();
    expect(service.state()).toBeNull();
    expect(localStorage.getItem('reserwaya.cookie-consent')).toBeNull();
  });
});
