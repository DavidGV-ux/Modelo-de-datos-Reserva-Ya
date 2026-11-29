import { describe, expect, it } from 'vitest';
import { parseSetupError } from './business-setup-errors';

const translate = (key: string): string => `T:${key}`;

describe('parseSetupError', () => {
  it('maplea errores conocidos a un mensaje traducido', () => {
    const parsed = parseSetupError(
      { error: { error: { code: 'TENANT_NAME_TAKEN', message: 'duplicado' } } },
      translate,
    );
    expect(parsed.message).toBe('T:onboarding.error_name_taken');
  });

  it('coloca las excepciones de validación debajo de cada campo', () => {
    const parsed = parseSetupError(
      {
        error: {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'invalid onboarding payload',
            details: {
              issues: [
                { path: ['slug'], message: 'kebab-case requerido' },
                { path: ['phone'], message: 'teléfono inválido' },
              ],
            },
          },
        },
      },
      translate,
    );
    expect(parsed.fields['slug']).toBe('kebab-case requerido');
    expect(parsed.fields['phone']).toBe('teléfono inválido');
  });
});
