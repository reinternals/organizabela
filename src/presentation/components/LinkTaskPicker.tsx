import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { formatShortDate } from '@/core/dates';
import { formatOccurrence } from '@/domain/tasks/recurrence';
import { situationLabel } from '@/domain/tasks/taskRules';

import { useQuery } from '../hooks/data';
import { useColors } from '../theme/theme';
import { radius, spacing } from '../theme/tokens';
import { AppText } from './ui/AppText';
import { Badge, Button, Row, TextField } from './ui/primitives';
import { LoadingState } from './ui/states';

/** Quantas tarefas são desenhadas por vez (a lista completa continua acessível com "Mostrar mais"). */
export const LINK_PAGE_SIZE = 30;

/**
 * Seleção de tarefas existentes para vincular a uma etapa.
 * A lista vem do serviço (todas as tarefas elegíveis, de qualquer data ou categoria) e a
 * busca é feita por nome, sem diferenciar maiúsculas/minúsculas nem acentos.
 * Cada toque vincula uma tarefa; é possível vincular várias em sequência.
 */
export function LinkTaskPicker({ goalId, onLink }: { goalId: string; onLink: (taskId: string) => Promise<unknown> }) {
  const colors = useColors();
  const [query, setQuery] = useState('');
  const [visible, setVisible] = useState(LINK_PAGE_SIZE);
  const { data, loading } = useQuery((s) => s.goals.listLinkCandidates(goalId, query), [goalId, query]);

  return (
    <View style={{ gap: spacing.sm }}>
      <TextField
        label="Pesquisar tarefa"
        value={query}
        onChangeText={(t) => {
          setQuery(t);
          setVisible(LINK_PAGE_SIZE);
        }}
        placeholder="Digite o nome da tarefa"
        autoCorrect={false}
        returnKeyType="search"
        maxLength={100}
      />
      {loading && !data ? <LoadingState /> : null}
      {data ? (
        <AppText variant="caption" muted accessibilityLiveRegion="polite">
          {data.length === 0
            ? query.trim()
              ? `Nenhuma tarefa encontrada para “${query.trim()}”.`
              : 'Nenhuma tarefa disponível para vincular.'
            : `${data.length} tarefa(s) disponível(is)`}
        </AppText>
      ) : null}
      {data?.slice(0, visible).map(({ task, occurrence }) => {
        const occ = formatOccurrence(occurrence);
        return (
          <Pressable
            key={task.id}
            onPress={() => void onLink(task.id)}
            accessibilityRole="button"
            accessibilityLabel={`Vincular ${task.title}${occ ? `, ocorrência ${occ}` : ''}`}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              padding: spacing.sm,
              borderRadius: radius.md,
              backgroundColor: pressed ? colors.surfaceAlt : 'transparent',
              borderWidth: 1,
              borderColor: colors.border,
            })}
          >
            <View style={{ flex: 1, gap: 4 }}>
              <TaskTitleWithOccurrence title={task.title} occurrence={occ} />
              <Row gap={6} style={{ flexWrap: 'wrap' }}>
                <AppText variant="caption" muted>
                  {task.plannedDate ? formatShortDate(task.plannedDate) : 'Sem data'}
                </AppText>
                <AppText variant="caption" muted>{`· ${situationLabel(task)}`}</AppText>
              </Row>
            </View>
            <AppText variant="caption" color={colors.primary} style={{ fontWeight: '700' }}>
              Vincular
            </AppText>
          </Pressable>
        );
      })}
      {data && data.length > visible ? (
        <Button
          label={`Mostrar mais (${data.length - visible} restantes)`}
          variant="ghost"
          small
          onPress={() => setVisible((v) => v + LINK_PAGE_SIZE)}
        />
      ) : null}
    </View>
  );
}

/**
 * Nome da tarefa com a numeração da ocorrência logo ao lado ("Estudar japonês  2/3").
 * O título pode quebrar em até 2 linhas e a numeração desce para a linha seguinte em telas
 * estreitas: nada ultrapassa o card nem se sobrepõe aos botões.
 */
export function TaskTitleWithOccurrence({
  title,
  occurrence,
  done,
  variant = 'bodyStrong',
}: {
  title: string;
  occurrence: string | null;
  done?: boolean;
  variant?: 'bodyStrong' | 'caption';
}) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, minWidth: 0 }}>
      <AppText
        variant={variant}
        numberOfLines={2}
        style={[{ flexShrink: 1 }, done ? { textDecorationLine: 'line-through' } : null]}
      >
        {title}
      </AppText>
      {occurrence ? (
        <Badge label={occurrence} bg={colors.accent} fg={colors.accentDeep} />
      ) : null}
    </View>
  );
}
