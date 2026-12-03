import { router } from 'expo-router';
import { useState } from 'react';

import { formatShortDate } from '@/core/dates';
import { GOAL_STATUS_LABEL, type GoalStatus } from '@/domain/types';
import { AppText } from '@/presentation/components/ui/AppText';
import { Badge, Card, ChipGroup, IconButton, ProgressBar, Row, Screen } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';

/** Objetivos e desenvolvimento pessoal (spec §6.8). */
export default function Metas() {
  const colors = useColors();
  const [filter, setFilter] = useState<'active' | 'all'>('active');
  const { data, error, loading, reload } = useQuery((s) => s.goals.list());

  const list = (data ?? []).filter((g) => filter === 'all' || g.goal.status === 'active' || g.goal.status === 'paused');

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <AppText variant="display" accessibilityRole="header">
          Metas
        </AppText>
        <IconButton icon="add-circle" label="Novo objetivo" size={30} onPress={() => router.push('/goal/edit')} />
      </Row>
      <ChipGroup
        options={[
          { value: 'active', label: 'Em andamento' },
          { value: 'all', label: 'Todas' },
        ]}
        value={filter}
        onChange={(v) => setFilter(v as 'active' | 'all')}
      />

      {loading && !data ? <LoadingState /> : null}
      {error ? <ErrorState error={error} onRetry={reload} /> : null}
      {data && list.length === 0 ? (
        <EmptyState
          icon="flag-outline"
          title="Nenhum objetivo por aqui"
          message="Defina algo que você quer conquistar e divida em pequenas etapas."
          action={{ label: 'Criar objetivo', onPress: () => router.push('/goal/edit') }}
        />
      ) : null}

      {list.map(({ goal, category, progress }) => (
        <Card key={goal.id} onPress={() => router.push(`/goal/${goal.id}`)} accessibilityLabel={`${goal.title}, ${progress.percent}% concluído`}>
          <Row style={{ justifyContent: 'space-between' }}>
            <AppText variant="subtitle" style={{ flex: 1 }} numberOfLines={2}>
              {goal.title}
            </AppText>
            <AppText variant="bodyStrong" color={colors.primary}>{`${progress.percent}%`}</AppText>
          </Row>
          <ProgressBar value={progress.percent / 100} label={`Progresso de ${goal.title}`} color={goal.status === 'completed' ? colors.successDeep : colors.primary} />
          <Row style={{ flexWrap: 'wrap' }} gap={6}>
            {category ? <Badge label={category.name} bg={category.color} /> : null}
            <Badge label={`${progress.completedSteps}/${progress.totalSteps} etapas`} icon="footsteps-outline" />
            {goal.deadline ? <Badge label={`até ${formatShortDate(goal.deadline)}`} icon="calendar-outline" bg={colors.info} fg={colors.infoDeep} /> : null}
            {goal.status !== 'active' ? <Badge label={GOAL_STATUS_LABEL[goal.status as GoalStatus]} bg={colors.accent} fg={colors.accentDeep} /> : null}
          </Row>
        </Card>
      ))}
    </Screen>
  );
}
