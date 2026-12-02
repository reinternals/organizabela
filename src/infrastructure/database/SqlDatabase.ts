/**
 * Abstração mínima de banco SQL usada por migrations e repositórios.
 *
 * O app usa expo-sqlite; os testes usam node:sqlite. Ambos implementam `SqlDriver`
 * e são envolvidos por `SerializedDatabase`, que garante:
 * - operações de nível superior serializadas (uma conexão, sem intercalação);
 * - transações reais (BEGIN IMMEDIATE / COMMIT / ROLLBACK) na MESMA conexão,
 *   preservando `PRAGMA foreign_keys` (o withExclusiveTransactionAsync do expo-sqlite
 *   abre outra conexão e perderia o pragma).
 */
export type SqlValue = string | number | null;

export interface RunResult {
  changes: number;
}

/** Executor de comandos: usado pelos repositórios. Pode ser o banco ou uma transação. */
export interface SqlExecutor {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<RunResult>;
  get<T>(sql: string, params?: readonly SqlValue[]): Promise<T | null>;
  all<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
}

export interface SqlDatabase extends SqlExecutor {
  /** Executa `fn` atomicamente. Use somente o `tx` recebido dentro da função. */
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Driver bruto (sem controle de concorrência). */
export interface SqlDriver extends SqlExecutor {
  close(): Promise<void>;
}

class Mutex {
  private tail: Promise<void> = Promise.resolve();

  async lock(): Promise<() => void> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.tail;
    this.tail = previous.then(() => next);
    await previous;
    return release;
  }
}

export class SerializedDatabase implements SqlDatabase {
  private readonly mutex = new Mutex();

  constructor(private readonly driver: SqlDriver) {}

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.mutex.lock();
    try {
      return await fn();
    } finally {
      release();
    }
  }

  exec(sql: string) {
    return this.withLock(() => this.driver.exec(sql));
  }

  run(sql: string, params: readonly SqlValue[] = []) {
    return this.withLock(() => this.driver.run(sql, params));
  }

  get<T>(sql: string, params: readonly SqlValue[] = []) {
    return this.withLock(() => this.driver.get<T>(sql, params));
  }

  all<T>(sql: string, params: readonly SqlValue[] = []) {
    return this.withLock(() => this.driver.all<T>(sql, params));
  }

  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return this.withLock(async () => {
      let active = true;
      const guard = <R>(op: () => Promise<R>): Promise<R> => {
        if (!active) {
          return Promise.reject(new Error('Transação já encerrada: não use o executor fora do callback.'));
        }
        return op();
      };
      const tx: SqlExecutor = {
        exec: (sql) => guard(() => this.driver.exec(sql)),
        run: (sql, params = []) => guard(() => this.driver.run(sql, params)),
        get: (sql, params = []) => guard(() => this.driver.get(sql, params)),
        all: (sql, params = []) => guard(() => this.driver.all(sql, params)),
      };
      await this.driver.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(tx);
        await this.driver.exec('COMMIT');
        return result;
      } catch (error) {
        try {
          await this.driver.exec('ROLLBACK');
        } catch {
          // rollback falha se o SQLite já desfez a transação; o erro original é o relevante
        }
        throw error;
      } finally {
        active = false;
      }
    });
  }

  close() {
    return this.withLock(() => this.driver.close());
  }
}

/** Configurações aplicadas a toda conexão aberta. */
export const CONNECTION_PRAGMAS = 'PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;';

/** Conversões utilitárias SQLite <-> TypeScript. */
export const toBool = (value: unknown): boolean => value === 1 || value === true || value === '1';
export const fromBool = (value: boolean): number => (value ? 1 : 0);

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || value.length === 0) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
