import Ionicons from '@expo/vector-icons/Ionicons';
import { View } from 'react-native';

import { colors, radius, spacing } from '../theme/tokens';
import { AppText } from './ui/AppText';
import type { IconName } from './ui/primitives';

export function StatTile({
  icon,
  label,
  value,
  tone = colors.surfaceAlt,
  iconColor = colors.primary,
}: {
  icon: IconName;
  label: string;
  value: string;
  tone?: string;
  iconColor?: string;
}) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      style={{ flex: 1, minWidth: 140, backgroundColor: tone, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs }}
    >
      <Ionicons name={icon} size={18} color={iconColor} />
      <AppText variant="title">{value}</AppText>
      <AppText variant="caption" muted>
        {label}
      </AppText>
    </View>
  );
}
