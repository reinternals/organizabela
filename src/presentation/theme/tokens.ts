/**
 * Tokens de design (spec §7): minimalista, feminino, delicado, inspirado em papelaria japonesa.
 * Paleta pastel para superfícies; tons mais profundos (mesma família) para texto e ações,
 * garantindo contraste WCAG AA (>= 4.5:1) em todas as combinações texto/fundo usadas.
 *
 * Cores semânticas (`colors`) vêm do TEMA ATIVO: a paleta padrão abaixo ou as cores escolhidas
 * em Configurações › Aparência. Componentes leem `colors` por meio de `useColors()` (theme.ts),
 * que também os redesenha quando o tema muda. Nunca use valores hexadecimais soltos nas telas.
 */
import { DEFAULT_THEME_COLORS } from '@/domain/appearance/theme';
import type { ThemeColorKey } from '@/domain/types';

export const palette = {
  // Paleta da spec
  pink: '#F8CDE0',
  pinkLight: '#FCE8EF',
  lavender: '#DCD2F5',
  sky: '#D5EAF8',
  butter: '#FFF0C7',
  cream: '#FFF9F2',
  // Complementares
  mint: '#D7F0E3',
  peach: '#FCE3D3',
  white: '#FFFFFF',
  // Tons de contraste (texto e ações)
  plum: '#4A3B52', // texto principal (9.9:1 sobre creme)
  plumSoft: '#6B5B73', // texto secundário (5.3:1 ou mais nas superfícies)
  rose: '#B03A6B', // ação primária (5.7:1 com texto branco)
  roseDark: '#8E2D57',
  lavenderDeep: '#5E4A9E',
  skyDeep: '#285B85',
  mintDeep: '#24694A',
  amber: '#7A4E00',
  danger: '#9C2B3C',
  line: '#F1E4EA',
} as const;

/** Cores de estado (sucesso, aviso, informação, perigo): fixas, com contraste garantido. */
const statusColors = {
  info: palette.sky,
  infoDeep: palette.skyDeep,
  success: palette.mint,
  successDeep: palette.mintDeep,
  warning: palette.butter,
  warningDeep: palette.amber,
  danger: palette.danger,
  dangerSoft: '#F9D7DC',
  overlay: 'rgba(74, 59, 82, 0.35)',
} as const;

export type AppColors = Record<ThemeColorKey, string> & { primaryPressed: string } & { -readonly [K in keyof typeof statusColors]: string };

/**
 * Cores do tema ATIVO. Objeto único e estável, atualizado no lugar por `applyThemeColors`
 * (theme.ts). Leia sempre em tempo de renderização via `useColors()`.
 */
export const colors: AppColors = {
  ...DEFAULT_THEME_COLORS,
  primaryPressed: palette.roseDark,
  ...statusColors,
};

/** Fundos suaves dos cartões temáticos (tons de status, independentes do tema). */
export const cardTones = {
  pink: palette.pinkLight,
  lavender: '#EEE9FB',
  sky: '#EAF4FC',
  butter: '#FFF7E0',
  mint: '#E9F7EF',
} as const;

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const radius = { sm: 10, md: 16, lg: 22, xl: 28, pill: 999 } as const;

export const typography = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '700' as const, letterSpacing: -0.3 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const },
  subtitle: { fontSize: 17, lineHeight: 23, fontWeight: '600' as const },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400' as const },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontWeight: '600' as const },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' as const },
  overline: { fontSize: 12, lineHeight: 16, fontWeight: '700' as const, letterSpacing: 0.8 },
  timer: { fontSize: 56, lineHeight: 64, fontWeight: '300' as const, letterSpacing: 1 },
} as const;

export const shadow = {
  card: {
    shadowColor: '#C79AB2',
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
} as const;

/** Tamanho mínimo de alvo de toque (acessibilidade). */
export const MIN_TOUCH = 44;

export const priorityColor = {
  low: { bg: palette.sky, fg: palette.skyDeep },
  medium: { bg: palette.lavender, fg: palette.lavenderDeep },
  high: { bg: palette.peach, fg: '#8A3F1F' },
  urgent: { bg: palette.pink, fg: palette.roseDark },
} as const;

export const theme = { palette, colors, spacing, radius, typography, shadow };
export type Theme = typeof theme;
