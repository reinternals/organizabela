import { Redirect } from 'expo-router';
import { View } from 'react-native';

import { ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

/** Porta de entrada: perfil local existente → Início; senão → Onboarding. */
export default function Index() {
  const colors = useColors();
  const { data, error, loading, reload } = useQuery((s) => s.profile.hasCompletedOnboarding());
  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
        <LoadingState />
      </View>
    );
  }
  if (error) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.background }}>
        <ErrorState error={error} onRetry={reload} />
      </View>
    );
  }
  return <Redirect href={data ? '/(tabs)' : '/onboarding'} />;
}
