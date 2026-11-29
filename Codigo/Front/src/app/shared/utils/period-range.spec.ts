import { describe, expect, it } from 'vitest';
import { periodRange } from './period-range';

describe('periodRange', () => {
  it('calcula día, semana, mes y año con límites inclusivos', () => {
    expect(periodRange('day', '2026-11-29')).toEqual({ from: '2026-11-29', to: '2026-11-29' });
    expect(periodRange('week', '2026-11-29')).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    expect(periodRange('month', '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('year', '2026-11-29')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });
});
