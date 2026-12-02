import type { SqlExecutor } from '../SqlDatabase';

export interface Migration {
  /** Inteiro crescente e único. Nunca altere uma migration já publicada: crie outra. */
  version: number;
  name: string;
  up(tx: SqlExecutor): Promise<void>;
}
