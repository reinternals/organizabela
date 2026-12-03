import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, View } from 'react-native';

import { toUserMessage } from '@/core/errors';

import { useColors } from '../../theme/theme';
import { spacing } from '../../theme/tokens';
import { AppText } from './AppText';
import { Button, Card, type IconName } from './primitives';

/** Estados obrigatórios de tela (spec §7): carregando, vazio, erro e sucesso. */

export function LoadingState({ label = 'Carregando…' }: { label?: string }) {
  const colors = useColors();
  return (
    <View style={{ padding: spacing.xxl, alignItems: 'center', gap: spacing.md }} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.primary} size="large" />
      <AppText muted>{label}</AppText>
    </View>
  );
}

export function EmptyState({
  icon = 'flower-outline',
  title,
  message,
  action,
}: {
  icon?: IconName;
  title: string;
  message?: string;
  action?: { label: string; onPress: () => void };
}) {
  const colors = useColors();
  return (
    <Card tone="pink" style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
      <View style={{ backgroundColor: colors.surface, borderRadius: 40, padding: spacing.md }}>
        <Ionicons name={icon} size={30} color={colors.primary} />
      </View>
      <AppText variant="subtitle" center>
        {title}
      </AppText>
      {message ? (
        <AppText muted center>
          {message}
        </AppText>
      ) : null}
      {action ? <Button label={action.label} onPress={action.onPress} small style={{ marginTop: spacing.xs }} /> : null}
    </Card>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const colors = useColors();
  return (
    <Card tone="butter" style={{ alignItems: 'center' }}>
      <Ionicons name="cloud-offline-outline" size={28} color={colors.warningDeep} />
      <AppText variant="bodyStrong" center accessibilityRole="alert">
        {toUserMessage(error)}
      </AppText>
      {onRetry ? <Button label="Tentar de novo" onPress={onRetry} variant="secondary" small /> : null}
    </Card>
  );
}

export function SuccessBanner({ message }: { message: string }) {
  const colors = useColors();
  return (
    <Card tone="mint" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Ionicons name="checkmark-circle" size={20} color={colors.successDeep} />
      <AppText variant="bodyStrong" color={colors.successDeep} accessibilityLiveRegion="polite" style={{ flex: 1 }}>
        {message}
      </AppText>
    </Card>
  );
}
