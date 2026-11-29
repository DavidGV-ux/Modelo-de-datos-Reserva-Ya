import { describe, expect, it } from 'vitest';
import { FormControl } from '@angular/forms';
import { noDigitsValidator } from './text-validation';

describe('noDigitsValidator', () => {
  it('rechaza nombres con números y acepta nombres sin ellos', () => {
    expect(noDigitsValidator(new FormControl('Ana 2'))).toEqual({ noDigits: true });
    expect(noDigitsValidator(new FormControl('Ana María'))).toBeNull();
  });
});
