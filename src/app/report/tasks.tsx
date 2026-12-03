import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useLayoutEffect } from 'react';
import { View } from 'react-native';

import { formatShortDate, toDateKey, toTimeOfDay } from '@/core/dates';
import type { ReportPeriod } from '@/domain/reports/reports';
import { formatOccurrence } from '@/domain/tasks/recurrence';
import { PRIORITY_LABEL } from '@/domain/types';
import { TaskTitleWithOccurrence } from '@/presentation/components/LinkTaskPicker';
import { AppText } from '@/presentation/components/ui/AppText';
import { Badge, Button, Card, Row, Screen } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { periodLabel } from '@/presentation/format/period';
import { useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { priorityColor, spacing } from '@/presentation/theme/tokens';


const PERIODS: ReportPeriod[] = ['day', 'week', 'month'];

/**
 * Lista das tarefas por trás dos cards "Concluídas" e "Pendentes" do relatório.
 * Usa o MESMO cálculo do relatório (mesmo período e filtros): a quantidade exibida aqui é
 * sempre igual ao número do card.
 */
export default function ReportTasks() {
  const colors = useColors();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ kind: string; period: string; anchor: string }>();
  const kind = params.kind === 'pending' ? 'pending' : 'completed';
  const period = (PERIODS as string[]).includes(params.period ?? '') ? (params.period as ReportPeriod) : 'week';
  const anchor = params.anchor ?? toDateKey(new Date());

  const { data, error, loading, reload } = useQuery(
    async (s) => {
      const report = await s.reports.build(period, anchor);
      const tasks = kind === 'completed' ? report.completedTasks : report.pendingTasks;
      const [categories, positions] = await Promise.all([s.profile.listCategories(true), s.tasks.occurrencePositions(tasks)]);
      return { report, tasks, categories: new Map(categories.map((c) => [c.id, c])), positions };
    },
    [kind, period, anchor],
  );

  useLayoutEffect(() => {
    navigation.setOptions({ title: kind === 'completed' ? 'Tarefas concluídas' : 'Tarefas pendentes' });
  }, [navigation, kind]);

  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error || !data) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;
  const { report, tasks, categories, positions } = data;

  return (
    <Screen edges={['bottom']}>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="subtitle">{periodLabel(period, report.from, report.to)}</AppText>
        <AppText variant="caption" muted>
          {kind === 'completed'
            ? `${tasks.length} tarefa(s) concluída(s) no período`
            : `${tasks.length} tarefa(s) planejada(s) para o período e ainda não concluída(s)`}
        </AppText>
      </View>

      {tasks.length === 0 ? (
        <EmptyState
          icon={kind === 'completed' ? 'checkmark-done-outline' : 'sunny-outline'}
          title={kind === 'completed' ? 'Nenhuma conclusão' : 'Nada pendente'}
          message={kind === 'completed' ? 'Nenhuma tarefa foi concluída neste período.' : 'Todas as tarefas do período foram concluídas ou não há tarefas planejadas.'}
        />
      ) : (
        <Card>
          {tasks.map((t, i) => {
            const category = t.categoryId ? categories.get(t.categoryId) : null;
            const p = priorityColor[t.priority];
            const occ = formatOccurrence(positions.get(t.id) ?? null);
            const when =
              kind === 'completed' && t.completedAt
                ? `Concluída em ${formatShortDate(toDateKey(new Date(t.completedAt)))} às ${toTimeOfDay(new Date(t.completedAt))}`
                : t.plannedDate
                  ? `Planejada para ${formatShortDate(t.plannedDate)}${t.scheduledStart ? ` às ${toTimeOfDay(new Date(t.scheduledStart))}` : ''}`
                  : 'Sem data planejada';
            return (
              <View
                key={t.id}
                style={{ gap: 4, paddingVertical: spacing.sm, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.border }}
              >
                <TaskTitleWithOccurrence title={t.title} occurrence={occ} />
                <AppText variant="caption" muted>
                  {when}
                </AppText>
                <Row gap={6} style={{ flexWrap: 'wrap' }}>
                  <Badge label={`Prioridade ${PRIORITY_LABEL[t.priority].toLowerCase()}`} bg={p.bg} fg={p.fg} />
                  {category ? <Badge label={category.name} bg={category.color} /> : null}
                  {kind === 'completed' && t.plannedDate ? <Badge label={`Planejada: ${formatShortDate(t.plannedDate)}`} icon="calendar-outline" /> : null}
                  {t.status === 'in_progress' || t.status === 'paused' ? (
                    <Badge label={t.status === 'in_progress' ? 'Em andamento' : 'Pausada'} bg={colors.warning} fg={colors.warningDeep} />
                  ) : null}
                </Row>
                <Button label="Ver tarefa" icon="open-outline" variant="ghost" small onPress={() => router.push(`/task/${t.id}`)} style={{ alignSelf: 'flex-start' }} />
              </View>
            );
          })}
        </Card>
      )}
      <Button label="Voltar aos relatórios" icon="arrow-back" variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}
