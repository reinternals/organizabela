import Ionicons from '@expo/vector-icons/Ionicons';
import { View } from 'react-native';

import { formatShortDate, toTimeOfDay } from '@/core/dates';
import type { ProposedChange, Suggestion, Task } from '@/domain/types';

import { useColors } from '../theme/theme';
import { spacing } from '../theme/tokens';
import { AppText } from './ui/AppText';
import { Badge, Button, Card, Row } from './ui/primitives';

function describeSlot(s: ProposedChange['to'] | ProposedChange['from']): string {
  if (!s.plannedDate) return 'sem data';
  const date = formatShortDate(s.plannedDate);
  return s.start ? `${date} ${toTimeOfDay(new Date(s.start))}${s.end ? `–${toTimeOfDay(new Date(s.end))}` : ''}` : date;
}

export function describeChange(change: ProposedChange): string {
  if (change.kind === 'update_estimate') {
    return `${change.from.estimatedMinutes ?? '?'} min → ${change.to.estimatedMinutes} min`;
  }
  return `${describeSlot(change.from)} → ${describeSlot(change.to)}`;
}

interface Props {
  suggestion: Suggestion;
  tasks: Map<string, Task>;
  compact?: boolean;
  busy?: boolean;
  onAccept?: () => void;
  onReject?: () => void;
  onSnooze?: () => void;
  onEdit?: () => void;
  onOpen?: () => void;
}

/** Sugestão com título, explicação, motivo, atividades afetadas, horários e impacto (spec §6.7). */
export function SuggestionCard({ suggestion: s, tasks, compact, busy, onAccept, onReject, onSnooze, onEdit, onOpen }: Props) {
  const colors = useColors();
  return (
    <Card tone="lavender" onPress={compact ? onOpen : undefined} accessibilityLabel={`Sugestão: ${s.title}`}>
      <Row>
        <Ionicons name="sparkles" size={18} color={colors.accentDeep} />
        <AppText variant="bodyStrong" style={{ flex: 1 }}>
          {s.title}
        </AppText>
        {s.source === 'external_ai' ? <Badge label="IA" bg={colors.surface} fg={colors.accentDeep} /> : null}
      </Row>
      <AppText>{s.explanation}</AppText>
      {!compact && (
        <>
          <View style={{ gap: 2 }}>
            <AppText variant="overline" color={colors.accentDeep}>
              POR QUÊ
            </AppText>
            <AppText variant="caption">{s.reason}</AppText>
          </View>
          {s.proposedChanges.length > 0 && (
            <View style={{ gap: spacing.xs }}>
              <AppText variant="overline" color={colors.accentDeep}>
                O QUE MUDA
              </AppText>
              {s.proposedChanges.map((c) => (
                <View key={c.taskId} style={{ backgroundColor: colors.surface, borderRadius: 12, padding: spacing.sm, gap: 2 }}>
                  <AppText variant="bodyStrong">{tasks.get(c.taskId)?.title ?? 'Tarefa'}</AppText>
                  <AppText variant="caption" muted>
                    {describeChange(c)}
                  </AppText>
                </View>
              ))}
            </View>
          )}
          <View style={{ gap: 2 }}>
            <AppText variant="overline" color={colors.accentDeep}>
              IMPACTO
            </AppText>
            <AppText variant="caption">{s.impact}</AppText>
          </View>
          <Row style={{ flexWrap: 'wrap' }}>
            {onAccept ? (
              <Button label={s.proposedChanges.length ? 'Aceitar' : 'Entendi'} icon="checkmark" onPress={onAccept} loading={busy} small />
            ) : null}
            {onEdit && s.proposedChanges.some((c) => c.kind === 'reschedule') ? (
              <Button label="Editar" icon="create-outline" onPress={onEdit} variant="secondary" small disabled={busy} />
            ) : null}
            {onSnooze ? <Button label="Adiar" icon="time-outline" onPress={onSnooze} variant="secondary" small disabled={busy} /> : null}
            {onReject ? <Button label="Rejeitar" icon="close" onPress={onReject} variant="ghost" small disabled={busy} /> : null}
          </Row>
        </>
      )}
    </Card>
  );
}
