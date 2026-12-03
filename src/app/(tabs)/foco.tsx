import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { formatClock, formatDuration } from '@/core/dates';
import { PHASE_LABEL } from '@/domain/timer/pomodoro';
import { sessionElapsedSeconds } from '@/domain/timer/timeMath';
import { AppText } from '@/presentation/components/ui/AppText';
import { Button, Card, ChipGroup, ProgressBar, Row, Screen, SectionHeader, Sparkle } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { useMutation, useNow, useQuery } from '@/presentation/hooks/data';
import { useDataVersion } from '@/presentation/state/dataVersion';
import { useColors } from '@/presentation/theme/theme';
import { spacing, typography } from '@/presentation/theme/tokens';

/** Foco: cronômetro individual por tarefa e Pomodoro (spec §6.5 e §6.6). */
export default function Foco() {
  const colors = useColors();
  const [chosenMode, setMode] = useState<'timer' | 'pomodoro' | null>(null);
  const { data, error, loading, reload } = useQuery(async (s) => {
    const [active, pomodoro, open] = await Promise.all([s.timer.getActive(), s.pomodoro.getState(), s.tasks.listOpen()]);
    const stats = active?.task ? await s.timer.getTaskTime(active.task.id) : null;
    const pomodoroStats = pomodoro.task ? await s.timer.getTaskTime(pomodoro.task.id) : null;
    return { active, pomodoro, open, stats, pomodoroStats };
  });
  const { run, running: busy } = useMutation();
  const bump = useDataVersion((s) => s.bump);

  const ticking = data?.active?.session.status === 'running' || data?.pomodoro.status === 'running';
  const now = useNow(1000, ticking);

  // Sem escolha explícita, mostra o Pomodoro quando ele estiver ativo.
  const pomodoroActive = data?.pomodoro.status === 'running' || data?.pomodoro.status === 'paused' || data?.pomodoro.status === 'awaiting_focus';
  const mode = chosenMode ?? (pomodoroActive ? 'pomodoro' : 'timer');

  // Quando a fase do Pomodoro termina na tela, recarrega (a consolidação usa os timestamps).
  const endsAt = data?.pomodoro.endsAt ? new Date(data.pomodoro.endsAt).getTime() : null;
  const firedFor = useRef<number | null>(null);
  useEffect(() => {
    if (endsAt && now.getTime() >= endsAt && firedFor.current !== endsAt) {
      firedFor.current = endsAt;
      bump();
    }
  }, [now, endsAt, bump]);

  if (loading && !data) return <Screen><LoadingState /></Screen>;
  if (error) return <Screen><ErrorState error={error} onRetry={reload} /></Screen>;
  const { active, pomodoro, open, stats, pomodoroStats } = data!;

  const sessionSeconds = active ? sessionElapsedSeconds(active.session, now) : 0;
  const drift = active ? sessionSeconds - active.elapsedSeconds : 0; // segundos desde a última leitura
  const pomodoroRemaining = pomodoro.status === 'running' && endsAt ? Math.max(0, Math.round((endsAt - now.getTime()) / 1000)) : pomodoro.remainingSeconds;
  const pomodoroLive = pomodoro.status === 'running' ? pomodoro.plannedSeconds - pomodoroRemaining : pomodoro.elapsedSeconds;
  const candidates = open.filter((t) => t.id !== active?.task?.id);

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <AppText variant="display" accessibilityRole="header">
          Foco
        </AppText>
        <Sparkle kind="star" color={colors.accentDeep} />
      </Row>
      <ChipGroup
        options={[
          { value: 'timer', label: 'Cronômetro' },
          { value: 'pomodoro', label: 'Pomodoro' },
        ]}
        value={mode}
        onChange={(v) => setMode(v as 'timer' | 'pomodoro')}
      />

      {mode === 'timer' && (
        <>
          {active ? (
            <Card tone="lavender" style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
              <AppText variant="overline" color={colors.accentDeep}>
                {active.session.status === 'running' ? 'EM ANDAMENTO' : 'PAUSADA'}
              </AppText>
              <AppText variant="subtitle" center>
                {active.task?.title ?? 'Tarefa'}
              </AppText>
              <AppText
                style={[typography.timer, { color: colors.text }]}
                accessibilityRole="timer"
                accessibilityLabel={`Tempo da sessão: ${formatDuration(sessionSeconds)}`}
              >
                {formatClock(sessionSeconds)}
              </AppText>
              {stats ? (
                <View style={{ width: '100%', gap: spacing.xs }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <AppText variant="caption" muted>{`Total: ${formatDuration(stats.totalSeconds + drift)}`}</AppText>
                    <AppText variant="caption" muted>
                      {stats.plannedSeconds ? `Planejado: ${formatDuration(stats.plannedSeconds)}` : 'Sem estimativa'}
                    </AppText>
                  </Row>
                  {stats.plannedSeconds ? (
                    <>
                      <ProgressBar value={(stats.totalSeconds + drift) / stats.plannedSeconds} color={colors.accentDeep} label="Tempo usado da estimativa" />
                      <AppText variant="caption" muted center>
                        {stats.totalSeconds + drift >= stats.plannedSeconds
                          ? `Passou ${formatDuration(stats.totalSeconds + drift - stats.plannedSeconds)} da estimativa — tudo bem!`
                          : `Restam cerca de ${formatDuration(stats.plannedSeconds - stats.totalSeconds - drift)}`}
                      </AppText>
                    </>
                  ) : null}
                </View>
              ) : null}
              <Row style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                {active.session.status === 'running' ? (
                  <Button label="Pausar" icon="pause" onPress={() => run((s) => s.timer.pause())} loading={busy} />
                ) : (
                  <Button label="Retomar" icon="play" onPress={() => run((s) => s.timer.resume(active.task!.id))} loading={busy} />
                )}
                <Button label="Encerrar sessão" icon="stop" variant="secondary" onPress={() => run((s) => s.timer.stop(active.session.id))} disabled={busy} />
              </Row>
              {active.task ? (
                <Row style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                  <Button label="Concluir tarefa" icon="checkmark-done" variant="ghost" small onPress={() => run((s) => s.tasks.complete(active.task!.id))} />
                  <Button label="Detalhes" icon="document-text-outline" variant="ghost" small onPress={() => router.push(`/task/${active.task!.id}`)} />
                </Row>
              ) : null}
            </Card>
          ) : (
            <Card tone="sky">
              <Row>
                <Ionicons name="timer-outline" size={20} color={colors.infoDeep} />
                <AppText variant="bodyStrong">Escolha uma tarefa para começar</AppText>
              </Row>
              <AppText variant="caption" muted>
                O tempo continua contando mesmo com a tela bloqueada ou o app fechado.
              </AppText>
            </Card>
          )}
        </>
      )}

      {mode === 'pomodoro' && (
        <Card tone="pink" style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
          {pomodoro.status === 'running' || pomodoro.status === 'paused' ? (
            <>
              <AppText variant="overline" color={colors.primary}>
                {`${PHASE_LABEL[pomodoro.phase!].toUpperCase()} · CICLO ${pomodoro.cycle}`}
              </AppText>
              <AppText variant="subtitle" center>
                {pomodoro.task?.title ?? ''}
              </AppText>
              <AppText style={[typography.timer, { color: colors.text }]} accessibilityRole="timer" accessibilityLabel={`Faltam ${formatDuration(pomodoroRemaining)}`}>
                {formatClock(pomodoroRemaining)}
              </AppText>
              <ProgressBar value={pomodoro.plannedSeconds ? pomodoroLive / pomodoro.plannedSeconds : 0} label="Progresso da fase" />
              {pomodoroStats ? <AppText variant="caption" muted>{`Foco total nesta tarefa: ${formatDuration(pomodoroStats.totalSeconds)}`}</AppText> : null}
              <Row style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                {pomodoro.status === 'running' ? (
                  <Button label="Pausar" icon="pause" onPress={() => run((s) => s.pomodoro.pause())} loading={busy} />
                ) : (
                  <Button label="Retomar" icon="play" onPress={() => run((s) => s.pomodoro.resume())} loading={busy} />
                )}
                <Button label={pomodoro.phase === 'pomodoro_focus' ? 'Ir para a pausa' : 'Pular pausa'} icon="play-skip-forward" variant="secondary" onPress={() => run((s) => s.pomodoro.skip())} disabled={busy} />
                <Button label="Parar" icon="stop" variant="ghost" onPress={() => run((s) => s.pomodoro.stop())} disabled={busy} />
              </Row>
            </>
          ) : pomodoro.status === 'awaiting_focus' && pomodoro.task ? (
            <>
              <Sparkle kind="flower" size={24} />
              <AppText variant="subtitle" center>
                Pausa concluída!
              </AppText>
              <AppText muted center>{`Pronta para o foco ${pomodoro.cycle} em "${pomodoro.task.title}"?`}</AppText>
              <Button label="Começar próximo foco" icon="play" onPress={() => run((s) => s.pomodoro.startFocus(pomodoro.task!.id))} loading={busy} />
            </>
          ) : (
            <>
              <AppText variant="subtitle" center>
                Pomodoro
              </AppText>
              <AppText muted center>
                {`${pomodoro.config.focusMinutes} min de foco, ${pomodoro.config.shortBreakMinutes} min de pausa e ${pomodoro.config.longBreakMinutes} min de pausa longa a cada ${pomodoro.config.cyclesBeforeLongBreak} ciclos. Pausas não contam como tempo de trabalho.`}
              </AppText>
              <Button label="Ajustar tempos" icon="options-outline" variant="ghost" small onPress={() => router.push('/settings')} />
            </>
          )}
        </Card>
      )}

      <SectionHeader title={mode === 'timer' ? 'Iniciar cronômetro' : 'Focar em'} icon="list-outline" action={{ label: 'Nova', onPress: () => router.push('/task/edit') }} />
      {candidates.length === 0 ? (
        <EmptyState title="Nenhuma tarefa aberta" message="Crie uma tarefa para começar a focar." action={{ label: 'Criar tarefa', onPress: () => router.push('/task/edit') }} />
      ) : (
        <Card>
          {candidates.slice(0, 30).map((t) => (
            <Row key={t.id} style={{ justifyContent: 'space-between', minHeight: 44 }}>
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong" numberOfLines={1}>
                  {t.title}
                </AppText>
                <AppText variant="caption" muted>
                  {t.status === 'paused' ? 'Pausada' : t.status === 'in_progress' ? 'Em andamento' : t.estimatedMinutes ? `${t.estimatedMinutes} min estimados` : 'Sem estimativa'}
                </AppText>
              </View>
              <Button
                label={mode === 'timer' ? (t.status === 'paused' ? 'Retomar' : 'Iniciar') : 'Focar'}
                icon="play"
                small
                variant="secondary"
                disabled={busy}
                onPress={() => run(async (s) => { if (mode === "timer") await s.timer.start(t.id); else await s.pomodoro.startFocus(t.id); })}
              />
            </Row>
          ))}
        </Card>
      )}
    </Screen>
  );
}
