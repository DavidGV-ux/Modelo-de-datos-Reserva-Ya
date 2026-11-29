import { describe, expect, it } from 'vitest';
import { filterCities, sanitizePhone } from './form-inputs';
import { hasInappropriateText } from './text-validation';

describe('utilidades del formulario de negocio', () => {
  it('elimina letras del teléfono', () => {
    expect(sanitizePhone('+57 300 abc 123')).toBe('+57 300  123');
    expect(sanitizePhone('+57 (300) 123-4567')).toBe('+57 (300) 123-4567');
  });

  it('filtra ciudades por coincidencia', () => {
    const cities = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla'];
    expect(filterCities(cities, 'bo')).toEqual(['Bogotá']);
    expect(filterCities(cities, '')).toEqual(cities);
  });

  it('rechaza texto grosero o sexual', () => {
    expect(hasInappropriateText('Salón La Mierda')).toBe(true);
    expect(hasInappropriateText('servicios sexuales')).toBe(true);
    expect(hasInappropriateText('Salón Aurora')).toBe(false);
  });
});
