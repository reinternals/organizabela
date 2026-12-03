import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import {
  addDays,
  formatDuration,
  formatLongDate,
  formatShortDate,
  startOfWeek,
  toDateKey,
  toTimeOfDay,
  weekdayShort,
  weekdayOf,
} from '@/core/dates';
import { ROUTINE_KIND_LABEL } from '@/domain/types';
import { TaskRow } from '@/presentation/components/TaskRow';
import { AppText } from '@/presentation/components/ui/AppText';
import { Badge, Button, Card, ChipGroup, IconButton, Row, Screen, SectionHeader } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { useMutation, useNow, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { radius, spacing } from '@/presentation/theme/tokens';

/** Rotina e agenda por dia e por semana (spec §6.3). */
export default function Rotina() {
  const colors = useColors();
  const now = useNow(60_000);
  const today = toDateKey(now);
  const [view, setView] = useState<'day' | 'week'>('day');
  const [date, setDate] = useState(today);
  const { run } = useMutation();

  const { data, error, loading, reload } = useQuery(
    async (s) => {
      const categories = new Map((await s.profile.listCategories(true)).map((c) => [c.id, c]));
      const weekStartsOn = (await s.profile.getProfile())?.preferences.weekStartsOn ?? 1;
      const weekStart = startOfWeek(date, weekStartsOn);
      if (view === 'day') return { view: 'day' as const, day: await s.routines.agendaForDate(date), categories, weekStart };
      return { view: 'week' as const, week: await s.routines.agendaForWeek(weekStart), categories, weekStart };
    },
    [view, date],
  );
  // Respeita a preferência "A semana começa" (segunda por padrão).
  const weekStart = data?.weekStart ?? startOfWeek(date, 1);

  const shift = (n: number) => setDate(addDays(date, view === 'day' ? n : 7 * n));

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <AppText variant="display" accessibilityRole="header">
          Rotina
        </AppText>
        <Row gap={0}>
          <IconButton icon="archive-outline" label="Tarefas arquivadas" onPress={() => router.push('/task/archived')} />
          <IconButton icon="options-outline" label="Editar rotina" onPress={() => router.push('/routine')} />
          <IconButton icon="add-circle" label="Nova tarefa" size={30} onPress={() => router.push(`/task/edit?date=${date}`)} />
        </Row>
      </Row>

      <ChipGroup
        options={[
          { value: 'day', label: 'Dia' },
          { value: 'week', label: 'Semana' },
        ]}
        value={view}
        onChange={(v) => setView(v as 'day' | 'week')}
      />

      <Row style={{ justifyContent: 'space-between' }}>
        <IconButton icon="chevron-back" label={view === 'day' ? 'Dia anterior' : 'Semana anterior'} onPress={() => shift(-1)} />
        <Pressable onPress={() => setDate(today)} accessibilityRole="button" accessibilityLabel="Voltar para hoje" style={{ alignItems: 'center' }}>
          <AppText variant="subtitle">
            {view === 'day' ? formatLongDate(date) : `${formatShortDate(weekStart)} – ${formatShortDate(addDays(weekStart, 6))}`}
          </AppText>
          {date !== today ? (
            <AppText variant="caption" color={colors.primary}>
              Voltar para hoje
            </AppText>
          ) : null}
        </Pressable>
        <IconButton icon="chevron-forward" label={view === 'day' ? 'Próximo dia' : 'Próxima semana'} onPress={() => shift(1)} />
      </Row>

      {loading && !data ? <LoadingState /> : null}
      {error ? <ErrorState error={error} onRetry={reload} /> : null}

      {data?.view === 'day' && (
        <>
          <Row style={{ flexWrap: 'wrap' }}>
            <Badge label={`${formatDuration(data.day.freeMinutes * 60)} livres`} icon="leaf-outline" bg={colors.success} fg={colors.successDeep} />
            {data.day.conflicts.length > 0 ? (
              <Badge label={`${data.day.conflicts.length} conflito(s)`} icon="alert-circle-outline" bg={colors.warning} fg={colors.warningDeep} />
            ) : null}
          </Row>

          {data.day.conflicts.length > 0 && (
            <Card tone="butter">
              <AppText variant="bodyStrong">Horários sobrepostos</AppText>
              {data.day.conflicts.map((c, i) => (
                <AppText key={i} variant="caption">{`• ${c.a} e ${c.b}`}</AppText>
              ))}
              <Button label="Pedir ajuda ao assistente" icon="sparkles-outline" variant="secondary" small onPress={() => router.push('/assistant')} />
            </Card>
          )}

          {data.day.entries.length === 0 && data.day.unscheduled.length === 0 ? (
            <EmptyState
              icon="calendar-clear-outline"
              title="Nada planejado"
              message="Crie uma tarefa para este dia ou monte sua rotina."
              action={{ label: 'Nova tarefa', onPress: () => router.push(`/task/edit?date=${date}`) }}
            />
          ) : null}

          {data.day.entries.length > 0 && (
            <Card>
              {data.day.entries.map((e) => {
                const past = e.end < now;
                const isTask = e.kind === 'task' && e.task;
                return (
                  <Pressable
                    key={`${e.kind}-${e.id}`}
                    onPress={() => (isTask ? router.push(`/task/${e.id}`) : router.push(`/routine/item?id=${e.id}`))}
                    accessibilityRole="button"
                    accessibilityLabel={`${toTimeOfDay(e.start)} a ${toTimeOfDay(e.end)}: ${e.title}${e.fixed ? ', fixo' : ''}${e.conflict ? ', em conflito' : ''}`}
                    style={({ pressed }) => [
                      {
                        flexDirection: 'row',
                        gap: spacing.md,
                        paddingVertical: spacing.sm,
                        opacity: past ? 0.55 : pressed ? 0.7 : 1,
                      },
                    ]}
                  >
                    <View style={{ width: 52 }}>
                      <AppText variant="bodyStrong" color={colors.primary}>
                        {toTimeOfDay(e.start)}
                      </AppText>
                      <AppText variant="caption" muted>
                        {toTimeOfDay(e.end)}
                      </AppText>
                    </View>
                    <View
                      style={{
                        flex: 1,
                        borderRadius: radius.md,
                        padding: spacing.sm,
                        backgroundColor: isTask ? colors.surfaceAlt : colors.info,
                        borderWidth: e.conflict ? 1.5 : 0,
                        borderColor: colors.warningDeep,
                        gap: 2,
                      }}
                    >
                      <AppText variant="bodyStrong" style={isTask && e.task!.status === 'completed' ? { textDecorationLine: 'line-through' } : undefined}>
                        {e.title}
                      </AppText>
                      <Row gap={6}>
                        <AppText variant="caption" muted>
                          {isTask ? 'Tarefa' : ROUTINE_KIND_LABEL[e.routineItem?.kind ?? 'activity']}
                        </AppText>
                        {e.fixed ? <Ionicons name="lock-closed-outline" size={12} color={colors.textMuted} /> : null}
                        {e.conflict ? <Ionicons name="alert-circle" size={12} color={colors.warningDeep} /> : null}
                      </Row>
                    </View>
                  </Pressable>
                );
              })}
            </Card>
          )}

          {data.day.unscheduled.length > 0 && (
            <>
              <SectionHeader title="Sem horário" icon="albums-outline" />
              <Card>
                {data.day.unscheduled.map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    category={t.categoryId ? data.categories.get(t.categoryId) : null}
                    now={now}
                    onPress={() => router.push(`/task/${t.id}`)}
                    onToggleComplete={() => run(async (s) => { if (t.status === "completed") await s.tasks.reopen(t.id); else await s.tasks.complete(t.id); })}
                  />
                ))}
              </Card>
            </>
          )}
        </>
      )}

      {data?.view === 'week' && (
        <View style={{ gap: spacing.sm }}>
          {data.week.map((day) => {
            const tasks = day.entries.filter((e) => e.kind === 'task').length + day.unscheduled.length;
            const isToday = day.date === today;
            return (
              <Card
                key={day.date}
                tone={isToday ? 'pink' : 'surface'}
                onPress={() => {
                  setDate(day.date);
                  setView('day');
                }}
                accessibilityLabel={`${weekdayShort(weekdayOf(day.date))} ${formatShortDate(day.date)}: ${tasks} tarefas`}
              >
                <Row style={{ justifyContent: 'space-between' }}>
                  <AppText variant="bodyStrong">{`${weekdayShort(weekdayOf(day.date))} · ${formatShortDate(day.date)}`}</AppText>
                  <Row gap={6}>
                    <Badge label={`${tasks} tarefa(s)`} />
                    {day.conflicts.length ? <Badge label="conflito" bg={colors.warning} fg={colors.warningDeep} /> : null}
                  </Row>
                </Row>
                {day.entries.slice(0, 4).map((e) => (
                  <AppText key={`${e.kind}-${e.id}`} variant="caption" muted numberOfLines={1}>
                    {`${toTimeOfDay(e.start)} · ${e.title}`}
                  </AppText>
                ))}
                {day.entries.length > 4 ? <AppText variant="caption" muted>{`+${day.entries.length - 4}`}</AppText> : null}
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}
