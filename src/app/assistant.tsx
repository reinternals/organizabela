import { useState } from 'react';
import { View } from 'react-native';

import { combine, toDateKey, toTimeOfDay } from '@/core/dates';
import type { ProposedChange, Suggestion } from '@/domain/types';
import { DateTimeField } from '@/presentation/components/DateTimeField';
import { SuggestionCard } from '@/presentation/components/SuggestionCard';
import { AppText } from '@/presentation/components/ui/AppText';
import { Button, Card, Row, Screen, Sparkle } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '@/presentation/components/ui/states';
import { useMutation, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

type Edits = Record<string, { date: string | null; time: string | null }>;

/** Assistente (spec §6.7): sugestões explicadas; nada muda sem aprovação. */
export default function Assistant() {
  const colors = useColors();
  const { data, error, loading, reload } = useQuery(async (s) => {
    const pending = await s.assistant.listPending();
    const ids = [...new Set(pending.flatMap((p) => p.affectedTaskIds))];
    const tasks = await Promise.all(ids.map((id) => s.tasks.get(id)));
    return { pending, tasks: new Map(tasks.filter((t) => !!t).map((t) => [t!.id, t!])), ai: s.assistant.externalStatus() };
  });
  const { run, running } = useMutation();
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [edits, setEdits] = useState<Edits>({});

  const generate = async () => {
    setNotice(null);
    const result = await run((s) => s.assistant.generate());
    if (!result) return;
    if (result.notice) setNotice(result.notice);
    else if (result.suggestions.length === 0) setNotice('Está tudo em ordem! Nenhum ajuste necessário agora. ✨');
    else setNotice(null);
  };

  const act = async (id: string, fn: Parameters<typeof run>[0]) => {
    setBusyId(id);
    await run(fn);
    setBusyId(null);
  };

  const startEdit = (s: Suggestion) => {
    const initial: Edits = {};
    for (const c of s.proposedChanges) {
      if (c.kind !== 'reschedule') continue;
      initial[c.taskId] = { date: c.to.plannedDate, time: c.to.start ? toTimeOfDay(new Date(c.to.start)) : null };
    }
    setEdits(initial);
    setEditing(s.id);
  };

  const acceptEdited = (s: Suggestion) => {
    const changes: ProposedChange[] = s.proposedChanges.map((c) => {
      const e = edits[c.taskId];
      if (c.kind !== 'reschedule' || !e) return c;
      const minutes =
        c.to.start && c.to.end ? Math.round((new Date(c.to.end).getTime() - new Date(c.to.start).getTime()) / 60000) : (c.to.estimatedMinutes ?? 30);
      const start = e.date && e.time ? combine(e.date, e.time) : null;
      return {
        ...c,
        to: {
          ...c.to,
          plannedDate: e.date,
          start: start ? start.toISOString() : null,
          end: start ? new Date(start.getTime() + minutes * 60000).toISOString() : null,
        },
      };
    });
    void act(s.id, async (svc) => {
      await svc.assistant.accept(s.id, changes);
      setEditing(null);
    });
  };

  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;

  return (
    <Screen edges={['bottom']}>
      <Card tone="lavender">
        <Row>
          <Sparkle color={colors.accentDeep} />
          <AppText variant="subtitle">Reorganizar com calma</AppText>
        </Row>
        <AppText variant="caption">
          Analiso atrasos, conflitos, excesso de atividades, estimativas e objetivos parados. Compromissos fixos nunca são movidos e nada muda sem a sua aprovação.
        </AppText>
        <AppText variant="caption" muted>
          {data?.ai.state === 'available' ? 'Usando o assistente local + IA externa.' : 'Usando o assistente local (funciona sem internet).'}
        </AppText>
        <Button label="Analisar minha agenda" icon="sparkles" onPress={generate} loading={running && !busyId} />
      </Card>

      {notice ? <SuccessBanner message={notice} /> : null}

      {data && data.pending.length === 0 && !notice ? (
        <EmptyState icon="sparkles-outline" title="Nenhuma sugestão pendente" message="Toque em “Analisar minha agenda” quando quiser uma ajuda." />
      ) : null}

      {data?.pending.map((s) => (
        <View key={s.id} style={{ gap: spacing.sm }}>
          <SuggestionCard
            suggestion={s}
            tasks={data.tasks}
            busy={busyId === s.id}
            onAccept={() => act(s.id, (svc) => svc.assistant.accept(s.id))}
            onReject={() => act(s.id, (svc) => svc.assistant.reject(s.id))}
            onSnooze={() => act(s.id, (svc) => svc.assistant.snooze(s.id))}
            onEdit={() => (editing === s.id ? setEditing(null) : startEdit(s))}
          />
          {editing === s.id && (
            <Card tone="sky">
              <AppText variant="bodyStrong">Escolha outros horários</AppText>
              <AppText variant="caption" muted>
                Vou conferir se o novo horário está livre antes de aplicar.
              </AppText>
              {s.proposedChanges
                .filter((c) => c.kind === 'reschedule')
                .map((c) => (
                  <View key={c.taskId} style={{ gap: spacing.xs }}>
                    <AppText variant="caption" style={{ fontWeight: '600' }}>
                      {data.tasks.get(c.taskId)?.title ?? 'Tarefa'}
                    </AppText>
                    <DateTimeField
                      label="Dia"
                      mode="date"
                      value={edits[c.taskId]?.date ?? null}
                      minimumDate={new Date()}
                      onChange={(date) => setEdits({ ...edits, [c.taskId]: { time: edits[c.taskId]?.time ?? null, date: date ?? toDateKey(new Date()) } })}
                      allowClear={false}
                    />
                    <DateTimeField
                      label="Horário"
                      mode="time"
                      value={edits[c.taskId]?.time ?? null}
                      onChange={(time) => setEdits({ ...edits, [c.taskId]: { date: edits[c.taskId]?.date ?? null, time } })}
                    />
                  </View>
                ))}
              <Row>
                <Button label="Cancelar" variant="ghost" small onPress={() => setEditing(null)} />
                <Button label="Aplicar meus horários" icon="checkmark" small onPress={() => acceptEdited(s)} loading={busyId === s.id} />
              </Row>
            </Card>
          )}
        </View>
      ))}
    </Screen>
  );
}
