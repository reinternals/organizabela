/** Altura útil da barra (ícone + rótulo), sem contar a área do sistema. */
export const TAB_BAR_CONTENT_HEIGHT = 58;
/** Folga visual mínima entre a barra do app e a navegação do sistema. */
export const TAB_BAR_MIN_BOTTOM_GAP = 8;
const TAB_BAR_TOP_PADDING = 6;

/**
 * Medidas da barra inferior a partir do inset inferior real do aparelho
 * (`useSafeAreaInsets().bottom`): 0 em aparelhos sem barra do sistema sobreposta,
 * ~48 com botões de navegação do Android, ~16–34 com barra de gestos/home indicator.
 * Nunca usa margem fixa: o espaço inferior acompanha o aparelho.
 */
export function tabBarMetrics(bottomInset: number): { height: number; paddingTop: number; paddingBottom: number } {
  const inset = Number.isFinite(bottomInset) && bottomInset > 0 ? bottomInset : 0;
  const paddingBottom = Math.max(inset, TAB_BAR_MIN_BOTTOM_GAP);
  return {
    height: TAB_BAR_CONTENT_HEIGHT + TAB_BAR_TOP_PADDING + paddingBottom,
    paddingTop: TAB_BAR_TOP_PADDING,
    paddingBottom,
  };
}
