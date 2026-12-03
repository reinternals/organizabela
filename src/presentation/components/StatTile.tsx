import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, View } from 'react-native';

import { useColors } from '../theme/theme';
import { radius, spacing } from '../theme/tokens';
import { AppText } from './ui/AppText';
import { Row, type IconName } from './ui/primitives';

/** Largura mínima: abaixo disso o card desce para a linha seguinte (flexWrap no container). */
const MIN_TILE_WIDTH = 140;

export function StatTile({
  icon,
  label,
  value,
  tone,
  iconColor,
  onPress,
  accessibilityHint,
}: {
  icon: IconName;
  label: string;
  value: string;
  tone?: string;
  iconColor?: string;
  /** Card interativo (ex.: abre a lista de tarefas correspondente). */
  onPress?: () => void;
  accessibilityHint?: string;
}) {
  const colors = useColors();
  // O container externo divide a largura da linha (flexGrow/flexBasis); o conteúdo tem altura
  // natural. Nada de `flex: 1` dentro de um container sem altura, que zera a altura no Android.
  const outer = { flexGrow: 1, flexBasis: MIN_TILE_WIDTH, minWidth: MIN_TILE_WIDTH, alignSelf: 'stretch' as const };
  const body = (
    <View
      style={{ flexGrow: 1, backgroundColor: tone ?? colors.surfaceAlt, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs }}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <Ionicons name={icon} size={18} color={iconColor ?? colors.primary} />
        {onPress ? <Ionicons name="chevron-forward" size={16} color={colors.textMuted} /> : null}
      </Row>
      <AppText variant="title" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </AppText>
      <AppText variant="caption" muted>
        {label}
      </AppText>
    </View>
  );
  if (!onPress) {
    return (
      <View style={outer} accessible accessibilityLabel={`${label}: ${value}`}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [outer, pressed && { opacity: 0.8 }]}
    >
      {body}
    </Pressable>
  );
}
