import { describe, expect, it } from 'vitest';
import { saveReturnUrl, takeReturnUrl } from './return-url';

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('returnUrl de reserva', () => {
  it('se consume una sola vez y devuelve la ruta interna', () => {
    const storage = fakeStorage();
    saveReturnUrl('/cafe/reservar?servicio=abc', storage);

    expect(takeReturnUrl(storage)).toBe('/cafe/reservar?servicio=abc');
    expect(takeReturnUrl(storage)).toBeNull();
  });

  it('ignora URLs externas, datos corruptos y retornos vencidos', () => {
    const storage = fakeStorage();
    saveReturnUrl('https://example.com', storage);
    expect(takeReturnUrl(storage)).toBeNull();

    storage.setItem('reservaya:return-url', '{no-es-json');
    expect(takeReturnUrl(storage)).toBeNull();

    storage.setItem(
      'reservaya:return-url',
      JSON.stringify({ url: '/cafe/reservar', savedAt: Date.now() - 31 * 60 * 1000 }),
    );
    expect(takeReturnUrl(storage)).toBeNull();
  });
});
