import { toDateKey } from '@/core/dates';
import { DomainError } from '@/core/errors';
import type { BackupPort, FileTransferProvider } from '@/domain/providers';

import type { AppContext } from '../context';

/** Exportação, restauração e exclusão de dados (spec §9). */
export class DataService {
  constructor(
    private readonly ctx: AppContext,
    private readonly backup: BackupPort,
    private readonly files: FileTransferProvider | null,
  ) {}

  /** Conteúdo JSON do backup (também usado nos testes). */
  async exportJson(): Promise<string> {
    return JSON.stringify(await this.backup.export(this.ctx.clock.now().toISOString()), null, 2);
  }

  async exportToFile(): Promise<void> {
    if (!this.files || !(await this.files.isAvailable())) {
      throw new DomainError('integration_unavailable', 'Compartilhamento de arquivos indisponível neste aparelho.');
    }
    const name = `isabela-backup-${toDateKey(this.ctx.clock.now())}.json`;
    await this.files.shareText(name, await this.exportJson(), 'application/json');
  }

  /** Restaura a partir de um arquivo escolhido. Devolve null se a usuária cancelar. */
  async importFromFile(): Promise<{ rows: number } | null> {
    if (!this.files) throw new DomainError('integration_unavailable', 'Seleção de arquivos indisponível neste aparelho.');
    const text = await this.files.pickText(['application/json', 'text/plain', '*/*']);
    if (text === null) return null;
    return this.backup.restore(text);
  }

  restoreFromText(text: string): Promise<{ rows: number }> {
    return this.backup.restore(text);
  }

  deleteAll(): Promise<void> {
    return this.backup.deleteAll();
  }
}
