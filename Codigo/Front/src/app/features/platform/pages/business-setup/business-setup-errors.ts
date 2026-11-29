export interface BackendIssue {
  path?: Array<string | number>;
  message?: string;
}

export interface SetupFormError {
  code?: string;
  message?: string;
  details?: {
    field?: string;
    issues?: BackendIssue[];
  };
}

export interface ParsedSetupError {
  message: string;
  fields: Record<string, string>;
}

type Translate = (key: string) => string;

const CODE_KEYS: Record<string, string> = {
  TENANT_NAME_TAKEN: 'onboarding.error_name_taken',
  SLUG_TAKEN: 'onboarding.error_slug_taken',
  TENANT_CONFLICT: 'onboarding.error_slug_taken',
  UNAUTHORIZED: 'onboarding.auth_expired',
};

/**
 * Convierte la respuesta del backend en un mensaje general y errores por campo.
 * Las validaciones de Zod llegan en `details.issues` con `path` y `message`.
 */
export function parseSetupError(error: unknown, translate: Translate): ParsedSetupError {
  const body = (error as { error?: unknown })?.error;
  const payload = ((body as { error?: SetupFormError })?.error ?? body) as
    | SetupFormError
    | undefined;
  const fields: Record<string, string> = {};

  for (const issue of payload?.details?.issues ?? []) {
    const field = String(issue.path?.[issue.path.length - 1] ?? '');
    if (field && issue.message) fields[field] = issue.message;
  }
  const detailField = payload?.details?.field;
  if (typeof detailField === 'string' && payload?.message) fields[detailField] = payload.message;

  const code = payload?.code;
  const message = code && CODE_KEYS[code]
    ? translate(CODE_KEYS[code])
    : payload?.message ?? translate('common.error');

  return { message, fields };
}
