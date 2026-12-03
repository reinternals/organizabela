import { create } from 'zustand';

import { DEFAULT_THEME_COLORS, resolveThemeColors } from '@/domain/appearance/theme';
import type { ThemeColorKey } from '@/domain/types';

import { colors, type AppColors } from './tokens';

/**
 * Tema ativo. A fonte da verdade das escolhas é o SQLite (preferências da usuária); este store
 * só guarda uma versão para redesenhar a interface quando as cores mudam.
 */
interface ThemeState {
  version: number;
  overrides: Partial<Record<ThemeColorKey, string>>;
  apply: (overrides: Partial<Record<ThemeColorKey, string>>) => void;
}

/** Atualiza o objeto `colors` no lugar com a paleta padrão + escolhas válidas. */
export function applyThemeColors(overrides: Partial<Record<ThemeColorKey, string>> | undefined) {
  const resolved = resolveThemeColors(overrides);
  for (const key of Object.keys(DEFAULT_THEME_COLORS) as ThemeColorKey[]) colors[key] = resolved[key];
}

export const useThemeStore = create<ThemeState>((set) => ({
  version: 0,
  overrides: {},
  apply: (overrides) => {
    applyThemeColors(overrides);
    set((s) => ({ version: s.version + 1, overrides: { ...overrides } }));
  },
}));

/**
 * Cores do tema ativo. Todo componente que usa cores chama este hook: assim é redesenhado
 * quando a usuária muda a aparência, em todas as telas.
 */
export function useColors(): AppColors {
  useThemeStore((s) => s.version);
  return colors;
}
