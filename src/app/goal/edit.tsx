import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { PRIORITIES, PRIORITY_LABEL, type Category, type Goal, type Priority } from '@/domain/types';
import { DateTimeField } from '@/presentation/components/DateTimeField';
import { AppText } from '@/presentation/components/ui/AppText';
import { Button, ChipGroup, Field, IconButton, Row, Screen, TextField } from '@/presentation/components/ui/primitives';
import { ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { useMutation, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

/** Criação e edição de objetivo (spec §6.8). */
export default function GoalEdit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, error, loading, reload } = useQuery(
    async (s) => ({ goal: id ? (await s.goals.get(id)).goal : null, categories: await s.profile.listCategories() }),
    [id],
  );
  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error || !data) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;
  return <GoalForm key={data.goal?.updatedAt ?? 'new'} goal={data.goal} categories={data.categories} />;
}

function GoalForm({ goal, categories }: { goal: Goal | null; categories: Category[] }) {
  const colors = useColors();
  const { run, running, error: saveError } = useMutation();
  const [title, setTitle] = useState(goal?.title ?? '');
  const [description, setDescription] = useState(goal?.description ?? '');
  const [categoryId, setCategoryId] = useState<string | null>(goal?.categoryId ?? null);
  const [priority, setPriority] = useState<Priority>(goal?.priority ?? 'medium');
  const [startDate, setStartDate] = useState<string | null>(goal?.startDate ?? null);
  const [deadline, setDeadline] = useState<string | null>(goal?.deadline ?? null);
  const [steps, setSteps] = useState<string[]>(['']);

  const save = async () => {
    const input = { title, description: description || null, categoryId, priority, startDate, deadline };
    const saved = await run((s) => (goal ? s.goals.update(goal.id, input) : s.goals.create({ ...input, steps })), { silent: true });
    if (saved) router.back();
  };

  return (
    <Screen
      edges={['bottom']}
      footer={
        <View style={{ padding: spacing.lg, gap: spacing.sm }}>
          {saveError ? <AppText color={colors.danger} center accessibilityLiveRegion="polite">{saveError}</AppText> : null}
          <Button label={goal ? 'Salvar' : 'Criar objetivo'} icon="flag" onPress={save} loading={running} />
        </View>
      }
    >
      <TextField label="Objetivo" value={title} onChangeText={setTitle} placeholder="Ex.: Correr 5 km" maxLength={200} autoFocus={!goal} />
      <TextField label="Por que isso importa? (opcional)" value={description} onChangeText={setDescription} multiline maxLength={2000} />
      <Field label="Categoria">
        <ChipGroup
          options={[{ value: '', label: 'Nenhuma' }, ...categories.map((c) => ({ value: c.id, label: c.name, color: c.color }))]}
          value={categoryId ?? ''}
          onChange={(v) => setCategoryId(v || null)}
        />
      </Field>
      <Field label="Prioridade">
        <ChipGroup options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} value={priority} onChange={setPriority} />
      </Field>
      <DateTimeField label="Início (opcional)" mode="date" value={startDate} onChange={setStartDate} />
      <DateTimeField label="Prazo (opcional)" mode="date" value={deadline} onChange={setDeadline} />

      {!goal && (
        <Field label="Etapas" hint="Divida em passos pequenos. Você pode vincular tarefas a cada etapa depois.">
          <View style={{ gap: spacing.sm }}>
            {steps.map((step, i) => (
              <Row key={i}>
                <View style={{ flex: 1 }}>
                  <TextField label={`Etapa ${i + 1}`} value={step} onChangeText={(t) => setSteps(steps.map((s, j) => (j === i ? t : s)))} maxLength={200} />
                </View>
                <IconButton icon="remove-circle-outline" label={`Remover etapa ${i + 1}`} onPress={() => setSteps(steps.filter((_, j) => j !== i))} />
              </Row>
            ))}
            <Button label="Adicionar etapa" icon="add" variant="secondary" small onPress={() => setSteps([...steps, ''])} />
          </View>
        </Field>
      )}
    </Screen>
  );
}
