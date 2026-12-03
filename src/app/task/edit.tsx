import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';

import { isDomainError } from '@/core/errors';
import { toTimeOfDay, weekdayOf, weekdayShort } from '@/core/dates';
import { describeRecurrence } from '@/domain/tasks/recurrence';
import type { TaskInput } from '@/domain/tasks/taskRules';
import { PRIORITIES, PRIORITY_LABEL, type Priority, type RecurrenceRule } from '@/domain/types';
import { DateTimeField } from '@/presentation/components/DateTimeField';
import { AppText } from '@/presentation/components/ui/AppText';
import { Button, Card, ChipGroup, Field, MultiChipGroup, Screen, Stack, TextField, ToggleRow } from '@/presentation/components/ui/primitives';
import { ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { useMutation, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

interface FormValues {
  title: string;
  description: string;
  categoryId: string | null;
  priority: Priority;
  plannedDate: string | null;
  startTime: string | null;
  estimatedMinutes: string;
  deadline: string | null;
  repeat: 'none' | 'daily' | 'weekly' | 'monthly';
  interval: string;
  byWeekday: number[];
  until: string | null;
  isHabit: boolean;
  isFixed: boolean;
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: d, label: weekdayShort(d) }));
const DURATIONS = [15, 25, 30, 45, 60, 90, 120];

/** Criação e edição de tarefa (spec §6.4). Validação real no domínio (zod); a tela só exibe. */
export default function TaskEdit() {
  const colors = useColors();
  const params = useLocalSearchParams<{ id?: string; date?: string; stepId?: string }>();
  const id = typeof params.id === 'string' ? params.id : undefined;
  const { data, error, loading, reload } = useQuery(async (s) => ({
    task: id ? await s.tasks.get(id) : null,
    categories: await s.profile.listCategories(),
  }), [id]);
  const { run, running } = useMutation();
  const [fieldError, setFieldError] = useState<{ field?: string; message: string } | null>(null);
  /** Edição de uma ocorrência recorrente: também vale para as próximas (padrão), como em agendas. */
  const [applyToFuture, setApplyToFuture] = useState(true);

  const { control, handleSubmit, reset, watch, setValue } = useForm<FormValues>({
    defaultValues: {
      title: '',
      description: '',
      categoryId: null,
      priority: 'medium',
      plannedDate: typeof params.date === 'string' ? params.date : null,
      startTime: null,
      estimatedMinutes: '',
      deadline: null,
      repeat: 'none',
      interval: '1',
      byWeekday: [],
      until: null,
      isHabit: false,
      isFixed: false,
    },
  });

  useEffect(() => {
    const t = data?.task;
    if (!t) return;
    reset({
      title: t.title,
      description: t.description ?? '',
      categoryId: t.categoryId,
      priority: t.priority,
      plannedDate: t.plannedDate,
      startTime: t.scheduledStart ? toTimeOfDay(new Date(t.scheduledStart)) : null,
      estimatedMinutes: t.estimatedMinutes ? String(t.estimatedMinutes) : '',
      deadline: t.deadline,
      repeat: t.recurrence?.freq ?? 'none',
      interval: String(t.recurrence?.interval ?? 1),
      byWeekday: t.recurrence?.byWeekday ?? [],
      until: t.recurrence?.until ?? null,
      isHabit: t.isHabit,
      isFixed: t.isFixed,
    });
  }, [data?.task, reset]);

  const repeat = watch('repeat');
  const plannedDate = watch('plannedDate');

  const onSubmit = handleSubmit(async (v) => {
    setFieldError(null);
    const minutes = v.estimatedMinutes.trim() ? Number(v.estimatedMinutes.replace(',', '.')) : null;
    let recurrence: RecurrenceRule | null = null;
    if (v.repeat !== 'none') {
      recurrence = {
        freq: v.repeat,
        interval: Math.max(1, Number(v.interval) || 1),
        ...(v.repeat === 'weekly'
          ? { byWeekday: v.byWeekday.length ? v.byWeekday : plannedDate ? [weekdayOf(plannedDate)] : [] }
          : {}),
        until: v.until,
      };
    }
    const input: TaskInput = {
      title: v.title,
      description: v.description || null,
      categoryId: v.categoryId,
      priority: v.priority,
      plannedDate: v.plannedDate,
      startTime: v.plannedDate ? v.startTime : null,
      estimatedMinutes: minutes !== null && Number.isFinite(minutes) ? Math.round(minutes) : minutes === null ? null : -1,
      deadline: v.deadline,
      recurrence,
      isHabit: v.isHabit,
      isFixed: v.isFixed,
    };
    const saved = await run(
      async (s) => {
        try {
          if (id) return await s.tasks.update(id, input, { applyToFuture: !!data?.task?.seriesId && applyToFuture });
          const task =
            typeof params.stepId === 'string' ? await s.goals.createTaskForStep(params.stepId, input) : await s.tasks.create(input);
          return task;
        } catch (e) {
          if (isDomainError(e) && e.code === 'validation') {
            setFieldError({ field: e.details?.field as string | undefined, message: e.message });
          }
          throw e;
        }
      },
      { silent: true },
    );
    if (saved) router.back();
  });

  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;

  const err = (f: string) => (fieldError?.field === f ? fieldError.message : null);

  return (
    <Screen
      edges={['bottom']}
      footer={
        <View style={{ padding: spacing.lg, gap: spacing.sm }}>
          {fieldError && !['title', 'plannedDate', 'deadline', 'estimatedMinutes', 'recurrence', 'recurrence.byWeekday'].includes(fieldError.field ?? '') ? (
            <AppText color={colors.danger} center accessibilityLiveRegion="polite">
              {fieldError.message}
            </AppText>
          ) : null}
          <Button label={id ? 'Salvar alterações' : 'Criar tarefa'} icon="checkmark" onPress={onSubmit} loading={running} />
        </View>
      }
    >
      <Controller
        control={control}
        name="title"
        render={({ field }) => (
          <TextField label="Título" value={field.value} onChangeText={field.onChange} placeholder="O que você quer fazer?" maxLength={200} error={err('title')} autoFocus={!id} />
        )}
      />
      <Controller
        control={control}
        name="description"
        render={({ field }) => (
          <TextField label="Descrição (opcional)" value={field.value} onChangeText={field.onChange} multiline maxLength={2000} />
        )}
      />

      <Field label="Categoria">
        <Controller
          control={control}
          name="categoryId"
          render={({ field }) => (
            <ChipGroup
              options={[{ value: '', label: 'Nenhuma' }, ...(data?.categories ?? []).map((c) => ({ value: c.id, label: c.name, color: c.color }))]}
              value={field.value ?? ''}
              onChange={(v) => field.onChange(v || null)}
            />
          )}
        />
      </Field>

      <Field label="Prioridade">
        <Controller
          control={control}
          name="priority"
          render={({ field }) => (
            <ChipGroup options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} value={field.value} onChange={field.onChange} />
          )}
        />
      </Field>

      <Card>
        <Controller
          control={control}
          name="plannedDate"
          render={({ field }) => (
            <DateTimeField label="Dia planejado" mode="date" value={field.value} onChange={field.onChange} error={err('plannedDate')} />
          )}
        />
        {plannedDate ? (
          <Controller
            control={control}
            name="startTime"
            render={({ field }) => <DateTimeField label="Horário (opcional)" mode="time" value={field.value} onChange={field.onChange} />}
          />
        ) : null}
        <Controller
          control={control}
          name="estimatedMinutes"
          render={({ field }) => (
            <View style={{ gap: spacing.sm }}>
              <TextField
                label="Duração estimada (minutos)"
                value={field.value}
                onChangeText={field.onChange}
                keyboardType="number-pad"
                placeholder="Ex.: 30"
                error={err('estimatedMinutes')}
                maxLength={4}
              />
              <ChipGroup options={DURATIONS.map((d) => ({ value: String(d), label: `${d}min` }))} value={field.value} onChange={field.onChange} />
            </View>
          )}
        />
        <Controller
          control={control}
          name="deadline"
          render={({ field }) => (
            <DateTimeField label="Prazo final (opcional)" mode="date" value={field.value} onChange={field.onChange} error={err('deadline')} />
          )}
        />
      </Card>

      <Card>
        <Field label="Repetição" error={err('recurrence') ?? err('recurrence.byWeekday')}>
          <Controller
            control={control}
            name="repeat"
            render={({ field }) => (
              <ChipGroup
                options={[
                  { value: 'none', label: 'Não repete' },
                  { value: 'daily', label: 'Diária' },
                  { value: 'weekly', label: 'Semanal' },
                  { value: 'monthly', label: 'Mensal' },
                ]}
                value={field.value}
                onChange={(v) => {
                  field.onChange(v);
                  if (v === 'none') setValue('isHabit', false);
                }}
              />
            )}
          />
        </Field>
        {repeat !== 'none' && (
          <Stack gap={spacing.sm}>
            <Controller
              control={control}
              name="interval"
              render={({ field }) => (
                <TextField
                  label={`A cada quantos ${repeat === 'daily' ? 'dias' : repeat === 'weekly' ? 'semanas' : 'meses'}?`}
                  value={field.value}
                  onChangeText={field.onChange}
                  keyboardType="number-pad"
                  maxLength={2}
                />
              )}
            />
            {repeat === 'weekly' && (
              <Controller
                control={control}
                name="byWeekday"
                render={({ field }) => <MultiChipGroup options={WEEKDAYS} values={field.value} onChange={field.onChange} />}
              />
            )}
            <Controller
              control={control}
              name="until"
              render={({ field }) => <DateTimeField label="Repetir até (opcional)" mode="date" value={field.value} onChange={field.onChange} />}
            />
            <AppText variant="caption" muted>
              {describeRecurrence({ freq: repeat, interval: Number(watch('interval')) || 1, byWeekday: watch('byWeekday'), until: watch('until') })}
              {' · As próximas ocorrências aparecem na agenda com antecedência.'}
            </AppText>
            {data?.task?.recurrence?.slots?.length ? (
              <AppText variant="caption" muted>
                {`Horários por dia: ${describeRecurrence({ ...data.task.recurrence, until: null }).replace(/^Toda semana \(|\)$/g, '')}. ` +
                  'O horário acima vale para esta ocorrência (e para este dia da semana, se aplicar às próximas). ' +
                  'Mudar os dias da semana troca esses horários por um horário único.'}
              </AppText>
            ) : null}
          </Stack>
        )}
      </Card>

      <Card>
        <Controller
          control={control}
          name="isHabit"
          render={({ field }) => (
            <ToggleRow
              label="É um hábito"
              description={repeat === 'none' ? 'Escolha uma repetição para marcar como hábito.' : 'Conta nos relatórios de hábitos.'}
              value={field.value}
              onChange={(v) => {
                if (v && repeat === 'none') setValue('repeat', 'daily');
                field.onChange(v);
              }}
            />
          )}
        />
        <Controller
          control={control}
          name="isFixed"
          render={({ field }) => (
            <ToggleRow
              label="Compromisso fixo"
              description="O assistente nunca sugere mover esta tarefa."
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        {data?.task?.seriesId ? (
          <ToggleRow
            label="Aplicar às próximas ocorrências"
            description="Leva as mudanças para as próximas repetições pendentes. Concluídas e arquivadas não mudam."
            value={applyToFuture}
            onChange={setApplyToFuture}
          />
        ) : null}
      </Card>
    </Screen>
  );
}
