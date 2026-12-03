import type { ThemeColorKey } from '../types';

/**
 * Personalização de cores (tokens semânticos).
 * A paleta padrão é a identidade original do app (spec §7) e continua sendo o tema padrão.
 */
export const DEFAULT_THEME_COLORS: Record<ThemeColorKey, string> = {
  background: '#FFF9F2',
  surfaceAlt: '#FCE8EF',
  surface: '#FFFFFF',
  primary: '#B03A6B',
  primarySoft: '#F8CDE0',
  accent: '#DCD2F5',
  accentDeep: '#5E4A9E',
  text: '#4A3B52',
  textMuted: '#6B5B73',
  textOnPrimary: '#FFFFFF',
  border: '#F1E4EA',
  tabBar: '#FFFFFF',
  tabActive: '#B03A6B',
  tabInactive: '#6B5B73',
};

export type ThemeColorGroup = 'backgrounds' | 'buttons' | 'texts' | 'lines' | 'navigation';

export const THEME_GROUP_LABEL: Record<ThemeColorGroup, string> = {
  backgrounds: 'Fundos',
  buttons: 'Botões e destaque',
  texts: 'Textos',
  lines: 'Bordas e divisores',
  navigation: 'Navegação',
};

export const THEME_COLOR_META: { key: ThemeColorKey; label: string; group: ThemeColorGroup; hint: string }[] = [
  { key: 'background', label: 'Fundo principal', group: 'backgrounds', hint: 'Fundo de todas as telas' },
  { key: 'surfaceAlt', label: 'Fundo secundário', group: 'backgrounds', hint: 'Faixas, trilhas e realces suaves' },
  { key: 'surface', label: 'Cards', group: 'backgrounds', hint: 'Cartões, campos e botões secundários' },
  { key: 'primary', label: 'Botões principais', group: 'buttons', hint: 'Botões, ícones e links' },
  { key: 'textOnPrimary', label: 'Texto dos botões principais', group: 'buttons', hint: 'Texto sobre a cor dos botões' },
  { key: 'primarySoft', label: 'Botões secundários', group: 'buttons', hint: 'Borda dos botões secundários e seleções' },
  { key: 'accent', label: 'Destaque (fundo)', group: 'buttons', hint: 'Selos e cartões de destaque' },
  { key: 'accentDeep', label: 'Destaque (texto)', group: 'buttons', hint: 'Textos e ícones de destaque' },
  { key: 'text', label: 'Texto principal', group: 'texts', hint: 'Títulos e textos' },
  { key: 'textMuted', label: 'Texto secundário', group: 'texts', hint: 'Legendas e descrições' },
  { key: 'border', label: 'Bordas e divisores', group: 'lines', hint: 'Contornos e linhas' },
  { key: 'tabBar', label: 'Barra de navegação', group: 'navigation', hint: 'Fundo da barra inferior' },
  { key: 'tabActive', label: 'Aba selecionada', group: 'navigation', hint: 'Ícone e nome da aba atual' },
  { key: 'tabInactive', label: 'Abas não selecionadas', group: 'navigation', hint: 'Ícones e nomes das outras abas' },
];

export const THEME_COLOR_KEYS = THEME_COLOR_META.map((m) => m.key);

const HEX = /^#[0-9A-Fa-f]{6}$/;

export function isHexColor(value: string): boolean {
  return HEX.test(value);
}

/** Normaliza "#abc", "abc123" etc. para "#AABBCC"; null se inválido. */
export function normalizeHex(input: string): string | null {
  let v = input.trim().replace(/^#/, '');
  if (/^[0-9A-Fa-f]{3}$/.test(v)) v = v.split('').map((c) => c + c).join('');
  if (!/^[0-9A-Fa-f]{6}$/.test(v)) return null;
  return `#${v.toUpperCase()}`;
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Luminância relativa (WCAG 2.x). */
export function relativeLuminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** Razão de contraste WCAG entre duas cores (1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export function isDarkColor(hex: string): boolean {
  return relativeLuminance(hex) < 0.35;
}

export interface ContrastIssue {
  foreground: ThemeColorKey;
  background: ThemeColorKey;
  ratio: number;
  minimum: number;
  message: string;
}

/**
 * Pares texto/fundo que a interface realmente usa. Texto normal exige 4,5:1 (WCAG AA);
 * ícones e elementos de navegação exigem 3:1.
 */
const CONTRAST_RULES: { fg: ThemeColorKey; bg: ThemeColorKey; min: number; what: string }[] = [
  { fg: 'text', bg: 'background', min: 4.5, what: 'Texto principal sobre o fundo principal' },
  { fg: 'text', bg: 'surface', min: 4.5, what: 'Texto principal sobre os cards' },
  { fg: 'text', bg: 'surfaceAlt', min: 4.5, what: 'Texto principal sobre o fundo secundário' },
  { fg: 'textMuted', bg: 'background', min: 4.5, what: 'Texto secundário sobre o fundo principal' },
  { fg: 'textMuted', bg: 'surface', min: 4.5, what: 'Texto secundário sobre os cards' },
  { fg: 'textOnPrimary', bg: 'primary', min: 4.5, what: 'Texto dos botões principais' },
  { fg: 'primary', bg: 'surface', min: 4.5, what: 'Botões secundários e links sobre os cards' },
  { fg: 'primary', bg: 'background', min: 3, what: 'Ícones de ação sobre o fundo principal' },
  { fg: 'accentDeep', bg: 'accent', min: 4.5, what: 'Texto de destaque sobre o fundo de destaque' },
  { fg: 'text', bg: 'primarySoft', min: 4.5, what: 'Texto sobre seleções (botões secundários)' },
  { fg: 'tabActive', bg: 'tabBar', min: 3, what: 'Aba selecionada sobre a barra de navegação' },
  { fg: 'tabInactive', bg: 'tabBar', min: 3, what: 'Abas não selecionadas sobre a barra de navegação' },
];

/** Tema completo = padrão + escolhas válidas da usuária. */
export function resolveThemeColors(overrides: Partial<Record<ThemeColorKey, string>> | undefined): Record<ThemeColorKey, string> {
  const out = { ...DEFAULT_THEME_COLORS };
  for (const key of THEME_COLOR_KEYS) {
    const v = overrides?.[key];
    if (v && isHexColor(v)) out[key] = v.toUpperCase();
  }
  return out;
}

/** Verifica o contraste mínimo de todas as combinações usadas na interface. */
export function checkThemeContrast(colors: Record<ThemeColorKey, string>): ContrastIssue[] {
  const issues: ContrastIssue[] = [];
  for (const r of CONTRAST_RULES) {
    const ratio = contrastRatio(colors[r.fg], colors[r.bg]);
    if (ratio + 1e-9 < r.min) {
      issues.push({
        foreground: r.fg,
        background: r.bg,
        ratio: Math.round(ratio * 100) / 100,
        minimum: r.min,
        message: `${r.what}: contraste ${ratio.toFixed(1).replace('.', ',')}:1 (mínimo ${String(r.min).replace('.', ',')}:1).`,
      });
    }
  }
  return issues;
}

/** Sugestões de cores por grupo (paleta visual do seletor). */
export const THEME_SWATCHES: Record<ThemeColorGroup, string[]> = {
  backgrounds: ['#FFF9F2', '#FFFFFF', '#FCE8EF', '#F4F0FB', '#EEF6FC', '#FFF7E0', '#EEF8F2', '#F7F3EF', '#2B2230', '#1F2430'],
  buttons: ['#B03A6B', '#8E2D57', '#5E4A9E', '#285B85', '#24694A', '#7A4E00', '#9C2B3C', '#F8CDE0', '#DCD2F5', '#D5EAF8', '#FFF0C7', '#D7F0E3', '#FFFFFF'],
  texts: ['#4A3B52', '#2E2433', '#6B5B73', '#3D3D4E', '#1F2430', '#FFFFFF', '#F4EEF7', '#D9CFE0'],
  lines: ['#F1E4EA', '#E6DDF2', '#DCE8F2', '#EADFCF', '#D9D2DE', '#4A3B52'],
  navigation: ['#FFFFFF', '#FFF9F2', '#FCE8EF', '#F4F0FB', '#2B2230', '#B03A6B', '#5E4A9E', '#285B85', '#6B5B73', '#4A3B52', '#F8CDE0', '#D9CFE0'],
};
