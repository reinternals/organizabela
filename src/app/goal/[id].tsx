import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { formatLongDate, formatShortDate } from '@/core/dates';
import { formatOccurrence } from '@/domain/tasks/recurrence';
import { situationLabel } from '@/domain/tasks/taskRules';
import { GOAL_STATUS_LABEL, type GoalStatus } from '@/domain/types';
import { LinkTaskPicker, TaskTitleWithOccurrence } from '@/presentation/components/LinkTaskPicker';
import { AppText } from '@/presentation/components/ui/AppText';
import { Badge, Button, Card, IconButton, ProgressBar, Row, Screen, SectionHeader, TextField } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { confirm, useMutation, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

/** Detalhes do objetivo: etapas, tarefas vinculadas e progresso real. */
export default function GoalDetails() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useQuery(async (s) => ({ details: await s.goals.get(id) }), [id]);
  const { run, running } = useMutation();
  const [newStep, setNewStep] = useState('');
  const [linkingStep, setLinkingStep] = useState<string | null>(null);

  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error || !data) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;
  const { goal, category, progress, steps, lastActivityAt, occurrences } = data.details;

  const setStatus = (status: GoalStatus) => run((s) => s.goals.setStatus(goal.id, status));
  const remove = async () => {
    if (await confirm('Excluir objetivo?', 'As etapas serão apagadas. As tarefas vinculadas continuam existindo.', 'Excluir', true)) {
      const ok = await run(async (s) => {
        await s.goals.delete(goal.id);
        return true;
      });
      if (ok) router.back();
    }
  };

  return (
    <Screen edges={['bottom']}>
      <View style={{ gap: spacing.sm }}>
        <AppText variant="title">{goal.title}</AppText>
        <Row style={{ flexWrap: 'wrap' }} gap={6}>
          <Badge label={GOAL_STATUS_LABEL[goal.status]} bg={colors.accent} fg={colors.accentDeep} />
          {category ? <Badge label={category.name} bg={category.color} /> : null}
          {goal.deadline ? <Badge label={`Prazo: ${formatLongDate(goal.deadline)}`} icon="calendar-outline" bg={colors.info} fg={colors.infoDeep} /> : null}
        </Row>
        {goal.description ? <AppText muted>{goal.description}</AppText> : null}
      </View>

      <Card tone="pink">
        <Row style={{ justifyContent: 'space-between' }}>
          <AppText variant="subtitle">Progresso</AppText>
          <AppText variant="title" color={colors.primary}>{`${progress.percent}%`}</AppText>
        </Row>
        <ProgressBar value={progress.percent / 100} label="Progresso do objetivo" />
        <AppText variant="caption" muted>
          {`${progress.completedSteps}/${progress.totalSteps} etapas · ${progress.completedLinkedTasks}/${progress.linkedTasks} tarefas vinculadas concluídas`}
        </AppText>
        <AppText variant="caption" muted>
          {lastActivityAt ? `Última atividade: ${new Date(lastActivityAt).toLocaleDateString('pt-BR')}` : 'Ainda sem atividade registrada'}
        </AppText>
      </Card>

      <SectionHeader title="Etapas" icon="footsteps-outline" />
      {steps.length === 0 ? <EmptyState title="Sem etapas" message="Adicione o primeiro passo abaixo." /> : null}
      {steps.map((step, index) => (
        <Card key={step.id} tone={step.status === 'completed' ? 'mint' : 'surface'}>
          <Row>
            <Pressable
              onPress={() => run((s) => s.goals.setStepCompleted(step.id, step.status !== 'completed'))}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: step.status === 'completed' }}
              accessibilityLabel={`Etapa ${step.title}`}
              hitSlop={8}
            >
              <Ionicons name={step.status === 'completed' ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={step.status === 'completed' ? colors.successDeep : colors.primary} />
            </Pressable>
            <AppText variant="bodyStrong" style={{ flex: 1 }}>
              {step.title}
            </AppText>
            <IconButton icon="arrow-up" label="Mover para cima" size={18} onPress={() => run((s) => s.goals.moveStep(step.id, -1))} color={index === 0 ? colors.border : colors.textMuted} />
            <IconButton icon="trash-outline" label={`Excluir etapa ${step.title}`} size={18} color={colors.textMuted} onPress={async () => {
              if (await confirm('Excluir etapa?', 'As tarefas vinculadas não serão apagadas.', 'Excluir', true)) run((s) => s.goals.deleteStep(step.id));
            }} />
          </Row>
          {step.tasks.map((t) => {
            const occ = formatOccurrence(occurrences[t.id] ?? null);
            return (
              <Row key={t.id} style={{ alignItems: 'flex-start' }}>
                <Pressable
                  onPress={() => router.push(`/task/${t.id}`)}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.title}${occ ? `, ocorrência ${occ}` : ''}, ${situationLabel(t)}`}
                  style={{ flex: 1, minWidth: 0, gap: 2, paddingVertical: spacing.xs }}
                >
                  <TaskTitleWithOccurrence title={t.title} occurrence={occ} done={t.status === 'completed'} variant="caption" />
                  <AppText variant="caption" muted numberOfLines={1}>
                    {`${t.plannedDate ? `${formatShortDate(t.plannedDate)} · ` : ''}${situationLabel(t).toLowerCase()}`}
                  </AppText>
                </Pressable>
                <IconButton icon="unlink-outline" label={`Desvincular ${t.title}`} size={16} color={colors.textMuted} onPress={() => run((s) => s.goals.unlinkTask(step.id, t.id))} />
              </Row>
            );
          })}
          <Row style={{ flexWrap: 'wrap' }}>
            <Button label="Nova tarefa" icon="add" variant="ghost" small onPress={() => router.push(`/task/edit?stepId=${step.id}`)} />
            <Button label={linkingStep === step.id ? 'Fechar' : 'Vincular existente'} icon="link-outline" variant="ghost" small onPress={() => setLinkingStep(linkingStep === step.id ? null : step.id)} />
          </Row>
          {linkingStep === step.id && (
            <LinkTaskPicker goalId={goal.id} onLink={(taskId) => run((s) => s.goals.linkTask(step.id, taskId))} />
          )}
        </Card>
      ))}
      <Row>
        <View style={{ flex: 1 }}>
          <TextField label="Nova etapa" value={newStep} onChangeText={setNewStep} placeholder="Próximo passo" maxLength={200} />
        </View>
        <IconButton
          icon="add-circle"
          size={32}
          label="Adicionar etapa"
          onPress={async () => {
            if (!newStep.trim()) return;
            const ok = await run((s) => s.goals.addStep(goal.id, { title: newStep }));
            if (ok) setNewStep('');
          }}
        />
      </Row>

      <SectionHeader title="Ações" icon="ellipsis-horizontal" />
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Editar" icon="create-outline" variant="secondary" small onPress={() => router.push(`/goal/edit?id=${goal.id}`)} />
        {goal.status === 'active' ? <Button label="Pausar" icon="pause" variant="secondary" small onPress={() => setStatus('paused')} disabled={running} /> : null}
        {goal.status === 'paused' || goal.status === 'archived' ? <Button label="Reativar" icon="play" variant="secondary" small onPress={() => setStatus('active')} /> : null}
        {goal.status !== 'completed' ? <Button label="Marcar como concluído" icon="trophy-outline" small onPress={() => setStatus('completed')} /> : <Button label="Reabrir" icon="refresh" variant="secondary" small onPress={() => setStatus('active')} />}
        {goal.status !== 'archived' ? <Button label="Arquivar" icon="archive-outline" variant="ghost" small onPress={() => setStatus('archived')} /> : null}
        <Button label="Excluir" icon="trash-outline" variant="danger" small onPress={remove} />
      </Row>
    </Screen>
  );
}
