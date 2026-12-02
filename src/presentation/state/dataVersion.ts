import { create } from 'zustand';

/**
 * Invalidação simples de dados: toda escrita bem-sucedida incrementa a versão e as telas
 * visíveis recarregam. O estado de verdade continua no SQLite — nada de cache paralelo.
 */
interface DataVersionState {
  version: number;
  bump: () => void;
}

export const useDataVersion = create<DataVersionState>((set) => ({
  version: 0,
  bump: () => set((s) => ({ version: s.version + 1 })),
}));
