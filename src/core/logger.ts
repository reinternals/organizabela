type Level = 'debug' | 'info' | 'warn' | 'error';

const SENSITIVE_KEY = /(token|secret|password|senha|key|authorization|email|phone)/i;

/** Remove valores sensíveis de objetos antes de registrar. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
  }
  return out;
}

function describeError(error: unknown) {
  if (error instanceof Error) return { name: error.name, message: error.message };
  return { message: String(error) };
}

export interface Logger {
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, error?: unknown, context?: Record<string, unknown>): void;
}

const isDev = typeof __DEV__ !== 'undefined' ? __DEV__ : false;

function write(level: Level, message: string, context?: unknown) {
  if (level === 'debug' && !isDev) return;
  const payload = context === undefined ? '' : redact(context);
  const sink = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  sink(`[${level}] ${message}`, payload);
}

export const consoleLogger: Logger = {
  debug: (m, c) => write('debug', m, c),
  info: (m, c) => write('info', m, c),
  warn: (m, c) => write('warn', m, c),
  error: (m, e, c) => write('error', m, { ...c, error: e === undefined ? undefined : describeError(e) }),
};

export const silentLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};
