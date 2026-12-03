import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { displayTime, weekdayShort } from '@/core/dates';
import { ROUTINE_KIND_LABEL, type Category, type RoutineItem, type RoutineItemKind } from '@/domain/types';
import { DateTimeField } from '@/presentation/components/DateTimeField';
import { AppText } from '@/presentation/components/ui/AppText';
import { Button, ChipGroup, Field, MultiChipGroup, Row, Screen, TextField, ToggleRow } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { confirm, useMutation, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: d, label: weekdayShort(d) }));
const KINDS: RoutineItemKind[] = ['activity', 'commitment', 'meal', 'rest', 'habit'];

/** Adicionar/editar atividade da rotina: horários, dias, descanso, refeições e compromissos. */
export default function RoutineItemScreen() {
  const params = useLocalSearchParams<{ id?: string; routineId?: string }>();
  const id = typeof params.id === 'string' ? params.id : undefined;
  const { data, error, loading, reload } = useQuery(async (s) => {
    const item = id ? ((await s.routines.listRoutines()).flatMap((r) => r.items).find((i) => i.id === id) ?? null) : null;
    return { item, categories: await s.profile.listCategories() };
  }, [id]);

  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error || !data) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;
  if (id && !data.item) return <Screen edges={[]}><EmptyState title="Atividade não encontrada" message="Ela pode ter sido excluída." /></Screen>;
  return <RoutineItemForm key={data.item?.updatedAt ?? 'new'} item={data.item} routineId={params.routineId as string | undefined} categories={data.categories} />;
}

function RoutineItemForm({ item, routineId, categories }: { item: RoutineItem | null; routineId?: string; categories: Category[] }) {
  const colors = useColors();
  const { run, running, error: saveError } = useMutation();
  const [title, setTitle] = useState(item?.title ?? '');
  const [kind, setKind] = useState<RoutineItemKind>(item?.kind ?? 'activity');
  const [startTime, setStartTime] = useState<string | null>(item?.startTime ?? '09:00');
  const [endTime, setEndTime] = useState<string | null>(item ? displayTime(item.endTime) : '10:00');
  const [everyDay, setEveryDay] = useState(item ? item.weekday === null : false);
  const [weekdays, setWeekdays] = useState<number[]>(item ? (item.weekday === null ? [] : [item.weekday]) : [1, 2, 3, 4, 5]);
  const [isFixed, setIsFixed] = useState(item?.isFixed ?? false);
  const [isActive, setIsActive] = useState(item?.isActive ?? true);
  const [categoryId, setCategoryId] = useState<string | null>(item?.categoryId ?? null);

  const save = async () => {
    const base = { title, kind, startTime: startTime ?? '', endTime: endTime ?? '', isFixed, categoryId };
    const ok = await run(
      async (s) => {
        if (item) return s.routines.updateItem(item.id, { ...base, weekday: everyDay ? null : (weekdays[0] ?? null), isActive });
        return s.routines.addItem(routineId as string, { ...base, weekdays: everyDay ? null : weekdays });
      },
      { silent: true },
    );
    if (ok) router.back();
  };

  return (
    <Screen
      edges={['bottom']}
      footer={
        <View style={{ padding: spacing.lg, gap: spacing.sm }}>
          {saveError ? <AppText color={colors.danger} center accessibilityLiveRegion="polite">{saveError}</AppText> : null}
          <Row>
            {item ? (
              <Button
                label="Excluir"
                variant="danger"
                icon="trash-outline"
                onPress={async () => {
                  if (await confirm('Excluir atividade?', 'Ela deixa de aparecer na agenda.', 'Excluir', true)) {
                    const ok = await run(async (s) => {
                      await s.routines.deleteItem(item.id);
                      return true;
                    });
                    if (ok) router.back();
                  }
                }}
                style={{ flex: 1 }}
              />
            ) : null}
            <Button label="Salvar" icon="checkmark" onPress={save} loading={running} style={{ flex: 2 }} />
          </Row>
        </View>
      }
    >
      <TextField label="Atividade" value={title} onChangeText={setTitle} placeholder="Ex.: Almoço, Academia, Aula" maxLength={120} />
      <Field label="Tipo">
        <ChipGroup options={KINDS.map((k) => ({ value: k, label: ROUTINE_KIND_LABEL[k] }))} value={kind} onChange={setKind} />
      </Field>
      <Row>
        <View style={{ flex: 1 }}>
          <DateTimeField label="Início" mode="time" value={startTime} onChange={setStartTime} allowClear={false} />
        </View>
        <View style={{ flex: 1 }}>
          <DateTimeField
            label="Fim"
            mode="time"
            value={endTime}
            onChange={setEndTime}
            allowClear={false}
            hint={startTime && endTime && endTime < startTime ? 'Termina no dia seguinte.' : undefined}
          />
        </View>
      </Row>
      <ToggleRow label="Todos os dias" value={everyDay} onChange={setEveryDay} />
      {!everyDay ? (
        <Field label={item ? 'Dia da semana' : 'Dias da semana'} hint={item ? 'Cada dia é um item independente.' : 'Será criado um item por dia, editável separadamente.'}>
          {item ? (
            <ChipGroup options={WEEKDAYS} value={weekdays[0] ?? null} onChange={(d) => setWeekdays([d])} />
          ) : (
            <MultiChipGroup options={WEEKDAYS} values={weekdays} onChange={setWeekdays} />
          )}
        </Field>
      ) : null}
      <Field label="Categoria">
        <ChipGroup
          options={[{ value: '', label: 'Nenhuma' }, ...categories.map((c) => ({ value: c.id, label: c.name, color: c.color }))]}
          value={categoryId ?? ''}
          onChange={(v) => setCategoryId(v || null)}
        />
      </Field>
      <ToggleRow label="Horário fixo" description="Sugestões automáticas nunca alteram ou sobrepõem este horário." value={isFixed} onChange={setIsFixed} />
      {item ? <ToggleRow label="Ativa" value={isActive} onChange={setIsActive} /> : null}
    </Screen>
  );
}
