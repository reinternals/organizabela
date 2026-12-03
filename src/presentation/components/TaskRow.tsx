import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { formatDuration, formatShortDate, toDateKey, toTimeOfDay } from '@/core/dates';
import { OVERDUE_LABEL, overdueReason } from '@/domain/tasks/taskRules';
import { PRIORITY_LABEL, TASK_STATUS_LABEL, type Category, type Task } from '@/domain/types';

import { useColors } from '../theme/theme';
import { MIN_TOUCH, priorityColor, radius, spacing } from '../theme/tokens';
import { AppText } from './ui/AppText';
import { Badge } from './ui/primitives';

interface Props {
  task: Task;
  category?: Category | null;
  now: Date;
  workedSeconds?: number;
  onPress: () => void;
  onToggleComplete?: () => void;
  onStart?: () => void;
  showDate?: boolean;
}

/** Linha de tarefa com conclusão rápida, horário, prioridade e situação. */
export function TaskRow({ task, category, now, workedSeconds, onPress, onToggleComplete, onStart, showDate }: Props) {
  const colors = useColors();
  const done = task.status === 'completed';
  const late = overdueReason(task, now);
  const time = task.scheduledStart ? toTimeOfDay(new Date(task.scheduledStart)) : null;
  const dateLabel = showDate && task.plannedDate && task.plannedDate !== toDateKey(now) ? formatShortDate(task.plannedDate) : null;
  const p = priorityColor[task.priority];

  return (
    <View style={[styles.row, done && { opacity: 0.6 }]}>
      {onToggleComplete ? (
        <Pressable
          onPress={onToggleComplete}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done }}
          accessibilityLabel={done ? `Reabrir ${task.title}` : `Concluir ${task.title}`}
          hitSlop={6}
          style={styles.check}
        >
          <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={done ? colors.successDeep : colors.primary} />
        </Pressable>
      ) : null}
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${task.title}. ${TASK_STATUS_LABEL[task.status]}${time ? `, às ${time}` : ''}`}
        style={({ pressed }) => [{ flex: 1, gap: 4, paddingVertical: spacing.xs }, pressed && { opacity: 0.7 }]}
      >
        <AppText variant="bodyStrong" style={done && { textDecorationLine: 'line-through' }} numberOfLines={2}>
          {task.title}
        </AppText>
        <View style={styles.meta}>
          {dateLabel ? <Badge label={dateLabel} icon="calendar-outline" /> : null}
          {time ? <Badge label={time} icon="time-outline" bg={colors.info} fg={colors.infoDeep} /> : null}
          {task.isFixed ? <Badge label="Fixo" icon="lock-closed-outline" bg={colors.accent} fg={colors.accentDeep} /> : null}
          {task.isHabit ? <Badge label="Hábito" icon="repeat" bg={colors.success} fg={colors.successDeep} /> : null}
          {task.priority === 'high' || task.priority === 'urgent' ? <Badge label={PRIORITY_LABEL[task.priority]} bg={p.bg} fg={p.fg} /> : null}
          {task.status === 'in_progress' || task.status === 'paused' ? (
            <Badge label={TASK_STATUS_LABEL[task.status]} bg={colors.warning} fg={colors.warningDeep} />
          ) : null}
          {late ? <Badge label={OVERDUE_LABEL[late]} icon="hourglass-outline" bg={colors.warning} fg={colors.warningDeep} /> : null}
          {category ? <Badge label={category.name} bg={category.color} /> : null}
          {workedSeconds ? <Badge label={formatDuration(workedSeconds)} icon="stopwatch-outline" /> : null}
        </View>
      </Pressable>
      {onStart && !done ? (
        <Pressable onPress={onStart} accessibilityRole="button" accessibilityLabel={`Iniciar cronômetro de ${task.title}`} hitSlop={6} style={[styles.play, { backgroundColor: colors.surfaceAlt }]}>
          <Ionicons name="play" size={18} color={colors.primary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: MIN_TOUCH },
  check: { minWidth: MIN_TOUCH - 8, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  play: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
