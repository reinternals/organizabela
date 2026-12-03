import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { displayTime, endsNextDay, weekdayShort } from '@/core/dates';
import { ROUTINE_KIND_LABEL } from '@/domain/types';
import { AppText } from '@/presentation/components/ui/AppText';
import { Badge, Button, Card, ChipGroup, Row, Screen, TextField, ToggleRow } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { confirm, useMutation, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

/** Edição de rotinas diárias e semanais (spec §6.3). */
export default function RoutineEditor() {
  const colors = useColors();
  const { data, error, loading, reload } = useQuery((s) => s.routines.listRoutines());
  const { run, running } = useMutation();
  const [name, setName] = useState('');
  const [type, setType] = useState<'daily' | 'weekly'>('weekly');

  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;

  return (
    <Screen edges={['bottom']}>
      <AppText muted>
        Rotinas reservam horários recorrentes (trabalho, refeições, descanso). Itens fixos nunca são movidos pelo assistente sem sua autorização.
      </AppText>

      {data?.length === 0 ? <EmptyState icon="calendar-outline" title="Nenhuma rotina ainda" message="Crie sua primeira rotina abaixo." /> : null}

      {data?.map((routine) => (
        <Card key={routine.id} tone={routine.active ? 'surface' : 'butter'}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <AppText variant="subtitle">{routine.name}</AppText>
              <AppText variant="caption" muted>
                {routine.recurrenceType === 'daily' ? 'Diária' : 'Semanal'}
              </AppText>
            </View>
          </Row>
          <ToggleRow
            label="Ativa"
            value={routine.active}
            onChange={(active) =>
              run((s) =>
                s.routines.updateRoutine(routine.id, {
                  name: routine.name,
                  recurrenceType: routine.recurrenceType,
                  startDate: routine.startDate,
                  endDate: routine.endDate,
                  active,
                }),
              )
            }
          />
          {routine.items.length === 0 ? <AppText variant="caption" muted>Sem atividades.</AppText> : null}
          {routine.items.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => router.push(`/routine/item?id=${item.id}`)}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${item.startTime} a ${displayTime(item.endTime)}${endsNextDay(item.endTime) ? ' do dia seguinte' : ''}`}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, opacity: pressed ? 0.7 : item.isActive ? 1 : 0.5 })}
            >
              <AppText variant="bodyStrong" color={colors.primary} style={{ width: 96 }}>
                {`${item.startTime}–${displayTime(item.endTime)}${endsNextDay(item.endTime) ? '⁺¹' : ''}`}
              </AppText>
              <View style={{ flex: 1 }}>
                <AppText>{item.title}</AppText>
                <AppText variant="caption" muted>
                  {`${ROUTINE_KIND_LABEL[item.kind]} · ${item.weekday === null ? 'todos os dias' : weekdayShort(item.weekday)}`}
                </AppText>
              </View>
              {item.isFixed ? <Badge label="Fixo" icon="lock-closed-outline" bg={colors.accent} fg={colors.accentDeep} /> : null}
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </Pressable>
          ))}
          <Row style={{ flexWrap: 'wrap' }}>
            <Button label="Adicionar atividade" icon="add" small variant="secondary" onPress={() => router.push(`/routine/item?routineId=${routine.id}`)} />
            <Button
              label="Excluir rotina"
              icon="trash-outline"
              small
              variant="ghost"
              onPress={async () => {
                if (await confirm('Excluir rotina?', `"${routine.name}" e suas atividades serão removidas. Suas tarefas não são afetadas.`, 'Excluir', true)) {
                  run((s) => s.routines.deleteRoutine(routine.id));
                }
              }}
            />
          </Row>
        </Card>
      ))}

      <Card tone="pink">
        <AppText variant="subtitle">Nova rotina</AppText>
        <TextField label="Nome" value={name} onChangeText={setName} placeholder="Ex.: Semana de trabalho" maxLength={80} />
        <ChipGroup
          options={[
            { value: 'weekly', label: 'Semanal' },
            { value: 'daily', label: 'Diária' },
          ]}
          value={type}
          onChange={(v) => setType(v as 'daily' | 'weekly')}
        />
        <Button
          label="Criar rotina"
          icon="add"
          loading={running}
          onPress={async () => {
            const created = await run((s) => s.routines.createRoutine({ name, recurrenceType: type }));
            if (created) setName('');
          }}
        />
      </Card>
    </Screen>
  );
}
