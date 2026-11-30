import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('respuestas binarias de la API', () => {
  it('serverless-http debe tratar las imágenes como base64', () => {
    const yml = readFileSync(resolve(process.cwd(), 'serverless.yml'), 'utf8');
    expect(yml).toMatch(/BINARY_CONTENT_TYPES:\s*['"]?image\/\*['"]?/);
  });
});
