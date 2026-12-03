import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tabBarMetrics } from '@/presentation/layout/tabBar';
import { useColors } from '@/presentation/theme/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TABS: { name: string; title: string; icon: IconName; iconActive: IconName }[] = [
  { name: 'index', title: 'Início', icon: 'home-outline', iconActive: 'home' },
  { name: 'rotina', title: 'Rotina', icon: 'calendar-outline', iconActive: 'calendar' },
  { name: 'foco', title: 'Foco', icon: 'timer-outline', iconActive: 'timer' },
  { name: 'metas', title: 'Metas', icon: 'flag-outline', iconActive: 'flag' },
  { name: 'relatorios', title: 'Relatórios', icon: 'bar-chart-outline', iconActive: 'bar-chart' },
];

/**
 * Barra inferior com cinco áreas (spec §7). A altura e o espaçamento inferior somam o inset
 * real do sistema (botões de navegação ou barra de gestos do Android, home indicator do iOS):
 * a barra nunca fica atrás da navegação do sistema e o conteúdo das telas termina acima dela.
 */
export default function TabsLayout() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const m = tabBarMetrics(insets.bottom);
  return (
    <Tabs
      safeAreaInsets={{ bottom: m.paddingBottom }}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.tabActive,
        tabBarInactiveTintColor: colors.tabInactive,
        tabBarStyle: {
          backgroundColor: colors.tabBar,
          borderTopColor: colors.border,
          height: m.height,
          paddingTop: m.paddingTop,
          paddingBottom: m.paddingBottom,
        },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        tabBarAllowFontScaling: false,
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarAccessibilityLabel: t.title,
            tabBarIcon: ({ color, focused, size }) => <Ionicons name={focused ? t.iconActive : t.icon} size={size} color={String(color)} />,
          }}
        />
      ))}
    </Tabs>
  );
}
