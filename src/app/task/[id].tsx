import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { formatClock, formatDuration, formatLongDate, formatShortDate, toDateKey, toTimeOfDay } from '@/core/dates';
import { describeRecurrence, formatOccurrence } from '@/domain/tasks/recurrence';
import { OVERDUE_LABEL, isOpen, situationLabel } from '@/domain/tasks/taskRules';
import { sessionElapsedSeconds } from '@/domain/timer/timeMath';
import { PRIORITY_LABEL, TASK_STATUS_LABEL, type TaskHistoryEntry } from '@/domain/types';
import { AppText } from '@/presentation/components/ui/AppText';
import { Badge, Button, Card, ProgressBar, Row, Screen, SectionHeader } from '@/presentation/components/ui/primitives';
import { ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { confirm, useMutation, useNow, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { priorityColor, spacing } from '@/presentation/theme/tokens';

const HISTORY_LABEL: Record<TaskHistoryEntry['eventType'], string> = {
  created: 'Criada',
  updated: 'Editada',
  status_changed: 'Status alterado',
  rescheduled: 'Reagendada',
  completed: 'Concluída',
  reopened: 'Reaberta',
  cancelled: 'Cancelada',
  time_logged: 'Tempo registrado',
  suggestion_applied: 'Sugestão aplicada',
};

function describeHistory(h: TaskHistoryEntry): string | null {
  try {
    if (h.eventType === 'time_logged' && h.newValue) return formatDuration(JSON.parse(h.newValue).seconds);
    if ((h.eventType === 'rescheduled' || h.eventType === 'suggestion_applied') && h.newValue) {
      const to = JSON.parse(h.newValue);
      const date = to.plannedDate ? formatShortDate(to.plannedDate) : 'sem data';
      const time = to.start ? ` ${toTimeOfDay(new Date(to.start))}` : '';
      return to.estimatedMinutes && h.eventType === 'suggestion_applied' && !to.start ? `${to.estimatedMinutes} min` : `${date}${time}`;
    }
    if (h.eventType === 'status_changed' && h.newValue === 'archived') return 'Arquivada (dia terminou sem conclusão)';
    if (h.eventType === 'status_changed' && h.oldValue === 'archived') return 'Restaurada do arquivo';
    if (h.eventType === 'status_changed' && h.newValue) return TASK_STATUS_LABEL[h.newValue as keyof typeof TASK_STATUS_LABEL] ?? null;
  } catch {
    return null;
  }
  return null;
}

/** Detalhes da tarefa: cronômetro, tempos planejado/acumulado/restante, sessões e histórico. */
export default function TaskDetails() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useQuery(
    async (s) => {
      const details = await s.tasks.getDetails(id);
      const [stats, sessions] = await Promise.all([s.timer.getTaskTime(id), s.timer.listSessions(id)]);
      return { ...details, stats, sessions };
    },
    [id],
  );
  const open = data?.sessions.find((s) => s.status !== 'ended') ?? null;
  const now = useNow(1000, open?.status === 'running');
  const { run, running } = useMutation();

  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error || !data) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;
  const { task, category, history, overdue, stats, sessions, occurrence } = data;
  const occ = formatOccurrence(occurrence);
  const archived = !!task.archivedAt;

  const current = open ? sessionElapsedSeconds(open, now) : 0;
  const drift = open ? current - open.elapsedSeconds : 0;
  const total = stats.totalSeconds + (open && (open.type === 'manual' || open.type === 'pomodoro_focus') ? drift : 0);
  const p = priorityColor[task.priority];
  const taskOpen = isOpen(task);

  const remove = async () => {
    if (await confirm('Excluir tarefa?', 'O histórico e o tempo registrado desta tarefa também serão apagados. Para guardar o histórico, prefira cancelar.', 'Excluir', true)) {
      const ok = await run(async (s) => {
        await s.tasks.delete(task.id);
        return true;
      });
      if (ok) router.back();
    }
  };

  return (
    <Screen edges={['bottom']}>
      <View style={{ gap: spacing.sm }}>
        <AppText variant="title">{task.title}</AppText>
        <Row style={{ flexWrap: 'wrap' }} gap={6}>
          <Badge label={situationLabel(task)} icon={archived ? 'archive-outline' : undefined} bg={task.status === 'completed' ? colors.success : archived ? colors.accent : colors.surfaceAlt} fg={task.status === 'completed' ? colors.successDeep : archived ? colors.accentDeep : colors.text} />
          {occ ? <Badge label={`Ocorrência ${occ}`} icon="repeat" bg={colors.accent} fg={colors.accentDeep} /> : null}
          <Badge label={`Prioridade ${PRIORITY_LABEL[task.priority].toLowerCase()}`} bg={p.bg} fg={p.fg} />
          {category ? <Badge label={category.name} bg={category.color} /> : null}
          {task.isFixed ? <Badge label="Fixo" icon="lock-closed-outline" bg={colors.accent} fg={colors.accentDeep} /> : null}
          {task.isHabit ? <Badge label="Hábito" icon="repeat" bg={colors.success} fg={colors.successDeep} /> : null}
          {overdue ? <Badge label={OVERDUE_LABEL[overdue]} icon="hourglass-outline" bg={colors.warning} fg={colors.warningDeep} /> : null}
        </Row>
        {task.description ? <AppText muted>{task.description}</AppText> : null}
      </View>

      <Card>
        <AppText variant="caption" muted>
          {task.plannedDate ? `📅 ${formatLongDate(task.plannedDate)}${task.scheduledStart ? ` às ${toTimeOfDay(new Date(task.scheduledStart))}` : ''}` : '📅 Sem dia planejado'}
        </AppText>
        {task.deadline ? <AppText variant="caption" muted>{`⏳ Prazo final: ${formatLongDate(task.deadline)}`}</AppText> : null}
        {task.recurrence ? <AppText variant="caption" muted>{`🔁 ${describeRecurrence(task.recurrence)}`}</AppText> : null}
      </Card>

      <Card tone="lavender">
        <AppText variant="subtitle">Tempo</AppText>
        {open ? (
          <AppText variant="title" color={colors.accentDeep} accessibilityRole="timer">
            {`${open.status === 'running' ? '▶' : '⏸'} ${formatClock(current)}`}
          </AppText>
        ) : null}
        <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <AppText variant="caption">{`Planejado: ${stats.plannedSeconds ? formatDuration(stats.plannedSeconds) : '—'}`}</AppText>
          <AppText variant="caption">{`Acumulado: ${formatDuration(total)}`}</AppText>
          <AppText variant="caption">{`Restante: ${stats.plannedSeconds ? formatDuration(Math.max(0, stats.plannedSeconds - total)) : '—'}`}</AppText>
        </Row>
        {stats.plannedSeconds ? <ProgressBar value={total / stats.plannedSeconds} color={colors.accentDeep} label="Tempo acumulado em relação ao planejado" /> : null}
        {taskOpen ? (
          <Row style={{ flexWrap: 'wrap' }}>
            {open?.status === 'running' && open.type === 'manual' ? (
              <Button label="Pausar" icon="pause" small onPress={() => run((s) => s.timer.pause())} loading={running} />
            ) : (
              <Button label={open ? 'Retomar' : 'Iniciar'} icon="play" small onPress={() => run((s) => s.timer.start(task.id))} loading={running} />
            )}
            {open ? <Button label="Encerrar sessão" icon="stop" small variant="secondary" onPress={() => run((s) => s.timer.stop(open.id))} /> : null}
            <Button label="Pomodoro" icon="nutrition-outline" small variant="ghost" onPress={async () => { await run((s) => s.pomodoro.startFocus(task.id)); router.push('/(tabs)/foco'); }} />
          </Row>
        ) : null}
      </Card>

      {archived ? (
        <Card tone="lavender">
          <AppText variant="caption">
            {`Arquivada em ${new Date(task.archivedAt!).toLocaleDateString('pt-BR')}: o dia planejado terminou sem conclusão. Nada foi apagado.`}
          </AppText>
          <Row style={{ flexWrap: 'wrap' }}>
            <Button label="Restaurar para hoje" icon="arrow-undo-outline" small onPress={() => run((s) => s.tasks.restoreArchived(task.id))} />
            <Button label="Marcar como concluída" icon="checkmark-done" small variant="secondary" onPress={() => run((s) => s.tasks.complete(task.id))} />
          </Row>
        </Card>
      ) : null}

      <Row style={{ flexWrap: 'wrap' }}>
        {archived ? null : taskOpen ? (
          <>
            <Button label="Concluir" icon="checkmark-done" onPress={() => run((s) => s.tasks.complete(task.id))} />
            <Button label="Editar" icon="create-outline" variant="secondary" onPress={() => router.push(`/task/edit?id=${task.id}`)} />
            <Button label="Para amanhã" icon="arrow-forward" variant="secondary" onPress={() => run((s) => s.tasks.postponeToTomorrow(task.id))} />
            <Button label="Cancelar" icon="close-circle-outline" variant="ghost" onPress={() => run((s) => s.tasks.cancel(task.id))} />
          </>
        ) : (
          <Button label="Reabrir" icon="refresh" variant="secondary" onPress={() => run((s) => s.tasks.reopen(task.id))} />
        )}
        <Button label="Excluir" icon="trash-outline" variant="danger" onPress={remove} />
      </Row>

      {sessions.length > 0 && (
        <>
          <SectionHeader title="Sessões" icon="stopwatch-outline" />
          <Card>
            {sessions.map((s) => (
              <Row key={s.id} style={{ justifyContent: 'space-between' }}>
                <AppText variant="caption">
                  {`${formatShortDate(toDateKey(new Date(s.startedAt)))} ${toTimeOfDay(new Date(s.startedAt))} · ${s.type === 'manual' ? 'Cronômetro' : s.type === 'pomodoro_focus' ? 'Pomodoro' : 'Pausa'}`}
                </AppText>
                <AppText variant="caption" muted>
                  {s.status === 'ended' ? formatDuration(s.durationSeconds) : s.status === 'running' ? 'em andamento' : 'pausada'}
                </AppText>
              </Row>
            ))}
          </Card>
        </>
      )}

      <SectionHeader title="Histórico" icon="time-outline" />
      <Card>
        {[...history].reverse().map((h) => {
          const extra = describeHistory(h);
          return (
            <Row key={h.id} style={{ alignItems: 'flex-start' }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primarySoft, marginTop: 6 }} />
              <View style={{ flex: 1 }}>
                <AppText variant="caption" style={{ fontWeight: '600' }}>
                  {`${HISTORY_LABEL[h.eventType]}${extra ? ` · ${extra}` : ''}`}
                </AppText>
                <AppText variant="caption" muted>
                  {new Date(h.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                </AppText>
              </View>
            </Row>
          );
        })}
      </Card>
    </Screen>
  );
}
