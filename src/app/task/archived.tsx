import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { formatShortDate, toDateKey, toTimeOfDay } from '@/core/dates';
import { formatOccurrence } from '@/domain/tasks/recurrence';
import { TASK_STATUS_LABEL } from '@/domain/types';
import { TaskTitleWithOccurrence } from '@/presentation/components/LinkTaskPicker';
import { AppText } from '@/presentation/components/ui/AppText';
import { Badge, Button, Card, Row, Screen, TextField } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { useMutation, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

const PAGE = 40;

/**
 * Tarefas arquivadas automaticamente (dia planejado terminou sem conclusão).
 * Nada foi apagado: dá para consultar, abrir o histórico e restaurar para hoje.
 */
export default function ArchivedTasks() {
  const colors = useColors();
  const [query, setQuery] = useState('');
  const [visible, setVisible] = useState(PAGE);
  const { data, error, loading, reload } = useQuery(
    async (s) => {
      const tasks = await s.tasks.listArchived(query);
      const [categories, positions] = await Promise.all([s.profile.listCategories(true), s.tasks.occurrencePositions(tasks)]);
      return { tasks, categories: new Map(categories.map((c) => [c.id, c])), positions };
    },
    [query],
  );
  const { run } = useMutation();

  return (
    <Screen edges={['bottom']}>
      <AppText muted>
        Tarefas cujo dia terminou sem conclusão vêm para cá automaticamente. O histórico, a categoria e o tempo
        registrado continuam guardados.
      </AppText>
      <TextField label="Pesquisar" value={query} onChangeText={(t) => { setQuery(t); setVisible(PAGE); }} placeholder="Nome da tarefa" autoCorrect={false} />
      {loading && !data ? <LoadingState /> : null}
      {error ? <ErrorState error={error} onRetry={reload} /> : null}
      {data && data.tasks.length === 0 ? (
        <EmptyState icon="archive-outline" title="Nada arquivado" message={query ? 'Nenhuma tarefa arquivada com esse nome.' : 'Tarefas não concluídas aparecerão aqui depois que o dia delas terminar.'} />
      ) : null}
      {data && data.tasks.length > 0 ? (
        <Card>
          <AppText variant="caption" muted>{`${data.tasks.length} tarefa(s) arquivada(s)`}</AppText>
          {data.tasks.slice(0, visible).map((t, i) => {
            const category = t.categoryId ? data.categories.get(t.categoryId) : null;
            return (
              <View key={t.id} style={{ gap: 4, paddingVertical: spacing.sm, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.border }}>
                <TaskTitleWithOccurrence title={t.title} occurrence={formatOccurrence(data.positions.get(t.id) ?? null)} />
                <AppText variant="caption" muted>
                  {`Planejada para ${t.plannedDate ? formatShortDate(t.plannedDate) : '—'}${t.scheduledStart ? ` às ${toTimeOfDay(new Date(t.scheduledStart))}` : ''} · arquivada em ${t.archivedAt ? formatShortDate(toDateKey(new Date(t.archivedAt))) : '—'}`}
                </AppText>
                <Row gap={6} style={{ flexWrap: 'wrap' }}>
                  <Badge label={`Status: ${TASK_STATUS_LABEL[t.status].toLowerCase()}`} />
                  {category ? <Badge label={category.name} bg={category.color} /> : null}
                </Row>
                <Row style={{ flexWrap: 'wrap' }}>
                  <Button label="Restaurar para hoje" icon="arrow-undo-outline" small variant="secondary" onPress={() => run((s) => s.tasks.restoreArchived(t.id))} />
                  <Button label="Detalhes" icon="open-outline" small variant="ghost" onPress={() => router.push(`/task/${t.id}`)} />
                </Row>
              </View>
            );
          })}
          {data.tasks.length > visible ? (
            <Button label={`Mostrar mais (${data.tasks.length - visible})`} variant="ghost" small onPress={() => setVisible((v) => v + PAGE)} />
          ) : null}
        </Card>
      ) : null}
    </Screen>
  );
}
