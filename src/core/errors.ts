export type DomainErrorCode =
  | 'validation'
  | 'not_found'
  | 'conflict'
  | 'invalid_state'
  | 'integration_unavailable';

/** Erro de regra de negócio com mensagem segura para exibir à usuária (pt-BR). */
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: DomainErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

export const notFound = (entity: string, id: string) =>
  new DomainError('not_found', `${entity} não encontrado(a).`, { entity, id });

export const invalidState = (message: string, details?: Record<string, unknown>) =>
  new DomainError('invalid_state', message, details);

export const validationError = (message: string, details?: Record<string, unknown>) =>
  new DomainError('validation', message, details);

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}

/** Converte qualquer erro em mensagem amigável, sem vazar detalhes internos. */
export function toUserMessage(error: unknown): string {
  if (isDomainError(error)) return error.message;
  return 'Algo não saiu como esperado. Seus dados continuam salvos no aparelho.';
}
