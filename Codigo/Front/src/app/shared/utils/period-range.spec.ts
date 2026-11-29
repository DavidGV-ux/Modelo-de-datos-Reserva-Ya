import { describe, expect, it } from 'vitest';
import { periodRange } from './period-range';

describe('periodRange', () => {
  it('calcula día, semana, mes y año con límites inclusivos', () => {
    expect(periodRange('day', '2026-11-29')).toEqual({ from: '2026-11-29', to: '2026-11-29' });
    expect(periodRange('week', '2026-11-29')).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    expect(periodRange('month', '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodRange('year', '2026-11-29')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('usa hoy si el input de fecha queda vacío', () => {
    const today = new Date().toISOString().slice(0, 10);
    const year = today.slice(0, 4);
    expect(periodRange('day', '')).toEqual({ from: today, to: today });
    expect(periodRange('year', 'Mon Nov 30')).toEqual({ from: `${year}-01-01`, to: `${year}-12-31` });
  });
});
