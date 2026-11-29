import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

const BLOCKED_TERMS = [
  'hijo de puta',
  'hijos de puta',
  'mierda',
  'joder',
  'jodido',
  'jodida',
  'jodidos',
  'jodidas',
  'puta',
  'putas',
  'puto',
  'putos',
  'cabrón',
  'cabrona',
  'cabrones',
  'cabronas',
  'coño',
  'cojones',
  'pene',
  'polla',
  'vagina',
  'sexual',
  'sexuales',
  'sexo',
  'sexos',
  'pornografia',
  'pornografico',
  'pornografica',
  'porno',
  'desnudo',
  'desnuda',
  'nudez',
  'orgasmo',
  'follar',
  'mamada',
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'asshole',
  'dick',
  'cock',
  'pussy',
  'porn',
  'nude',
  'naked',
  'orgasm',
] as const;

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
}

export function hasInappropriateText(value: string | null | undefined): boolean {
  if (!value) return false;
  const normalized = normalize(value);
  const words = new Set(normalized.split(' ').filter(Boolean));
  return BLOCKED_TERMS.some((term) => {
    const normalizedTerm = normalize(term);
    return normalizedTerm.includes(' ') ? normalized.includes(normalizedTerm) : words.has(normalizedTerm);
  });
}

export function inappropriateTextValidator(control: AbstractControl): ValidationErrors | null {
  return hasInappropriateText(control.value as string | null) ? { inappropriateText: true } : null;
}

/** Los nombres de profesionales no admiten dígitos. */
export function noDigitsValidator(control: AbstractControl): ValidationErrors | null {
  const value = typeof control.value === 'string' ? control.value : '';
  return value && /\d/.test(value) ? { noDigits: true } : null;
}
