import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppProvider } from '@/presentation/AppProvider';
import { colors } from '@/presentation/theme/tokens';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.primary,
            headerTitleStyle: { color: colors.text, fontWeight: '700' },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: colors.background },
            headerBackButtonDisplayMode: 'minimal',
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="onboarding" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="task/edit" options={{ title: 'Tarefa', presentation: 'modal' }} />
          <Stack.Screen name="task/[id]" options={{ title: 'Detalhes da tarefa' }} />
          <Stack.Screen name="goal/edit" options={{ title: 'Objetivo', presentation: 'modal' }} />
          <Stack.Screen name="goal/[id]" options={{ title: 'Objetivo' }} />
          <Stack.Screen name="routine/index" options={{ title: 'Editar rotina' }} />
          <Stack.Screen name="routine/item" options={{ title: 'Atividade da rotina', presentation: 'modal' }} />
          <Stack.Screen name="assistant" options={{ title: 'Assistente' }} />
          <Stack.Screen name="review" options={{ title: 'Revisão do dia' }} />
          <Stack.Screen name="settings/index" options={{ title: 'Configurações' }} />
          <Stack.Screen name="settings/categories" options={{ title: 'Categorias' }} />
          <Stack.Screen name="settings/integrations" options={{ title: 'Integrações' }} />
        </Stack>
      </AppProvider>
    </SafeAreaProvider>
  );
}
