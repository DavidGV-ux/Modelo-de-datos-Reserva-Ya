/** Mantiene solo caracteres válidos para un número con indicativo internacional. */
export function sanitizePhone(value: string): string {
  return value.replace(/[^0-9+()\-\s]/g, '');
}

/** Devuelve las primeras coincidencias para el autocompletado de ciudad. */
export function filterCities(cities: readonly string[], query: string): string[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return cities.slice(0, 50);
  return cities.filter((city) => city.toLocaleLowerCase().includes(needle)).slice(0, 50);
}
