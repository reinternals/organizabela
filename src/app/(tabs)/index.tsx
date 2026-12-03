import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { RefreshControl, View } from 'react-native';

import { formatClock, formatDuration, formatLongDate, toTimeOfDay } from '@/core/dates';
import { sessionElapsedSeconds } from '@/domain/timer/timeMath';
import { StatTile } from '@/presentation/components/StatTile';
import { SuggestionCard } from '@/presentation/components/SuggestionCard';
import { TaskRow } from '@/presentation/components/TaskRow';
import { AppText } from '@/presentation/components/ui/AppText';
import { Button, Card, IconButton, ProgressBar, Row, Screen, SectionHeader, Sparkle } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { useMutation, useNow, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

/** Início (spec §6.2): saudação, progresso, pendências, próximos compromissos, tarefa ativa e sugestões. */
export default function Dashboard() {
  const colors = useColors();
  const { data, error, loading, reload } = useQuery(async (s) => {
    const dash = await s.dashboard.today();
    const categories = await s.profile.listCategories(true);
    return { dash, categories: new Map(categories.map((c) => [c.id, c])) };
  });
  const running = data?.dash?.activeTimer?.session.status === 'running';
  const now = useNow(1000, running);
  const { run } = useMutation();

  if (loading && !data) return <Screen><LoadingState /></Screen>;
  if (error) return <Screen><ErrorState error={error} onRetry={reload} /></Screen>;
  const dash = data?.dash;
  if (!dash) return <Screen><EmptyState title="Perfil não encontrado" action={{ label: 'Criar perfil', onPress: () => router.replace('/onboarding') }} /></Screen>;

  const cats = data!.categories;
  const active = dash.activeTimer;
  const activeElapsed = active ? sessionElapsedSeconds(active.session, now) : 0;
  const pending = [...dash.carriedOver, ...dash.pendingToday];
  const tasksById = new Map([...pending, ...dash.completedToday].map((t) => [t.id, t]));

  return (
    <Screen refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.primary} />}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <AppText variant="caption" muted>
            {formatLongDate(dash.date)}
          </AppText>
          <Row gap={6} style={{ alignItems: 'flex-start' }}>
            <AppText variant="display" accessibilityRole="header" style={{ flexShrink: 1 }}>{`${dash.greeting}, ${dash.user.name}`}</AppText>
            <View style={{ paddingTop: 10 }}>
              <Sparkle kind="heart" size={16} />
            </View>
          </Row>
        </View>
        <IconButton icon="settings-outline" label="Configurações" onPress={() => router.push('/settings')} />
      </Row>

      <Card tone="pink">
        <Row style={{ justifyContent: 'space-between' }}>
          <AppText variant="subtitle">Progresso de hoje</AppText>
          <AppText variant="bodyStrong" color={colors.primary}>{`${dash.progress.percent}%`}</AppText>
        </Row>
        <ProgressBar value={dash.progress.percent / 100} label="Progresso do dia" />
        <AppText variant="caption" muted>
          {dash.progress.total === 0
            ? 'Nenhuma tarefa para hoje ainda.'
            : `${dash.progress.done} de ${dash.progress.total} atividades concluídas`}
        </AppText>
      </Card>

      <Row style={{ flexWrap: 'wrap' }}>
        <StatTile icon="stopwatch-outline" label="Tempo trabalhado hoje" value={formatDuration(dash.workedTodaySeconds + (running ? activeElapsed - (active!.elapsedSeconds) : 0))} />
        <StatTile icon="checkmark-done-outline" label="Concluídas" value={String(dash.completedToday.length)} tone={colors.success} iconColor={colors.successDeep} />
        <StatTile icon="list-outline" label="Pendentes" value={String(pending.length)} tone={colors.warning} iconColor={colors.warningDeep} />
      </Row>

      {active ? (
        <Card tone="lavender" onPress={() => router.push('/(tabs)/foco')} accessibilityLabel="Abrir tarefa ativa no Foco">
          <Row>
            <Ionicons name={running ? 'radio-button-on' : 'pause-circle'} size={18} color={colors.accentDeep} />
            <AppText variant="overline" color={colors.accentDeep}>
              {running ? 'EM ANDAMENTO' : 'PAUSADA'}
            </AppText>
          </Row>
          <AppText variant="subtitle">{active.task?.title ?? 'Tarefa'}</AppText>
          <AppText variant="title" color={colors.accentDeep}>{formatClock(activeElapsed)}</AppText>
        </Card>
      ) : (
        <Button label="Iniciar uma atividade" icon="play" onPress={() => router.push('/(tabs)/foco')} />
      )}

      {dash.upcoming.length > 0 && (
        <>
          <SectionHeader title="Próximos compromissos" icon="time-outline" action={{ label: 'Agenda', onPress: () => router.push('/(tabs)/rotina') }} />
          <Card>
            {dash.upcoming.map((e) => (
              <Row key={`${e.kind}-${e.id}`}>
                <AppText variant="bodyStrong" color={colors.primary} style={{ width: 54 }}>
                  {toTimeOfDay(e.start)}
                </AppText>
                <AppText style={{ flex: 1 }}>{e.title}</AppText>
                {e.fixed ? <Ionicons name="lock-closed-outline" size={14} color={colors.textMuted} accessibilityLabel="Fixo" /> : null}
              </Row>
            ))}
          </Card>
        </>
      )}

      {dash.suggestions.length > 0 && (
        <>
          <SectionHeader title="Sugestões do assistente" icon="sparkles-outline" action={{ label: 'Ver todas', onPress: () => router.push('/assistant') }} />
          {dash.suggestions.map((s) => (
            <SuggestionCard key={s.id} suggestion={s} tasks={tasksById} compact onOpen={() => router.push('/assistant')} />
          ))}
        </>
      )}

      <SectionHeader title="Para hoje" icon="flower-outline" action={{ label: 'Nova', onPress: () => router.push('/task/edit') }} />
      {pending.length === 0 && dash.completedToday.length === 0 ? (
        <EmptyState
          title="Dia livre por aqui"
          message="Adicione uma tarefa ou planeje com o assistente."
          action={{ label: 'Criar tarefa', onPress: () => router.push('/task/edit') }}
        />
      ) : (
        <Card>
          {pending.length === 0 ? <AppText muted>Tudo feito por hoje. Que orgulho! ✨</AppText> : null}
          {pending.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              category={t.categoryId ? cats.get(t.categoryId) : null}
              now={now}
              showDate
              onPress={() => router.push(`/task/${t.id}`)}
              onToggleComplete={() => run((s) => s.tasks.complete(t.id))}
              onStart={() => run((s) => s.timer.start(t.id))}
            />
          ))}
          {dash.completedToday.length > 0 && (
            <>
              <AppText variant="overline" muted style={{ marginTop: spacing.sm }}>
                CONCLUÍDAS HOJE
              </AppText>
              {dash.completedToday.map((t) => (
                <TaskRow
                  key={t.id}
                  task={t}
                  category={t.categoryId ? cats.get(t.categoryId) : null}
                  now={now}
                  onPress={() => router.push(`/task/${t.id}`)}
                  onToggleComplete={() => run((s) => s.tasks.reopen(t.id))}
                />
              ))}
            </>
          )}
        </Card>
      )}

      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Assistente" icon="sparkles-outline" variant="secondary" onPress={() => router.push('/assistant')} style={{ flex: 1 }} />
        <Button label="Revisão do dia" icon="moon-outline" variant="secondary" onPress={() => router.push('/review')} style={{ flex: 1 }} />
      </Row>
    </Screen>
  );
}
