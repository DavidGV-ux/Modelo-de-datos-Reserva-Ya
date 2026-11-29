export type PaymentPeriod = 'day' | 'week' | 'month' | 'year';

const key = (date: Date): string => date.toISOString().slice(0, 10);

/** Rango inclusivo en claves YYYY-MM-DD para los filtros del panel de pagos. */
export function periodRange(period: PaymentPeriod, value: string): { from: string; to: string } {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (period === 'day') return { from: value, to: value };
  if (period === 'week') {
    const monday = new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * 86_400_000);
    return { from: key(monday), to: key(new Date(monday.getTime() + 6 * 86_400_000)) };
  }
  if (period === 'month') {
    return {
      from: key(new Date(Date.UTC(year, month - 1, 1))),
      to: key(new Date(Date.UTC(year, month, 0))),
    };
  }
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}
