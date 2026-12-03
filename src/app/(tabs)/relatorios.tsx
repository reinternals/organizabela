import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { addDays, formatDuration, formatShortDate, parseDateKey, toDateKey, weekdayOf, weekdayShort } from '@/core/dates';
import type { ReportPeriod } from '@/domain/reports/reports';
import { StatTile } from '@/presentation/components/StatTile';
import { AppText } from '@/presentation/components/ui/AppText';
import { Card, ChipGroup, IconButton, ProgressBar, Row, Screen, SectionHeader } from '@/presentation/components/ui/primitives';
import { EmptyState, ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { periodLabel } from '@/presentation/format/period';
import { useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { radius, spacing } from '@/presentation/theme/tokens';


/** Relatórios diário, semanal e mensal, calculados com dados locais (spec §6.9). */
export default function Relatorios() {
  const colors = useColors();
  const [period, setPeriod] = useState<ReportPeriod>('week');
  const [anchor, setAnchor] = useState(toDateKey(new Date()));
  const { data: r, error, loading, reload } = useQuery((s) => s.reports.build(period, anchor), [period, anchor]);

  const shift = (n: number) => {
    if (period === 'day') setAnchor(addDays(anchor, n));
    else if (period === 'week') setAnchor(addDays(anchor, 7 * n));
    else {
      const d = parseDateKey(anchor);
      d.setDate(1);
      d.setMonth(d.getMonth() + n);
      setAnchor(toDateKey(d));
    }
  };

  const maxDay = r ? Math.max(1, ...r.byDay.map((d) => d.workedSeconds)) : 1;
  const totalCat = r ? Math.max(1, r.byCategory.reduce((s, c) => s + c.seconds, 0)) : 1;
  const plannedSeconds = (r?.plannedMinutes ?? 0) * 60;

  return (
    <Screen>
      <AppText variant="display" accessibilityRole="header">
        Relatórios
      </AppText>
      <ChipGroup
        options={[
          { value: 'day', label: 'Dia' },
          { value: 'week', label: 'Semana' },
          { value: 'month', label: 'Mês' },
        ]}
        value={period}
        onChange={(v) => setPeriod(v as ReportPeriod)}
      />
      <Row style={{ justifyContent: 'space-between' }}>
        <IconButton icon="chevron-back" label="Período anterior" onPress={() => shift(-1)} />
        <AppText variant="subtitle">{r ? periodLabel(period, r.from, r.to) : ''}</AppText>
        <IconButton icon="chevron-forward" label="Próximo período" onPress={() => shift(1)} />
      </Row>

      {loading && !r ? <LoadingState /> : null}
      {error ? <ErrorState error={error} onRetry={reload} /> : null}

      {r && (
        <>
          <Row style={{ flexWrap: 'wrap' }}>
            <StatTile
              icon="checkmark-done-outline"
              label="Concluídas"
              value={String(r.completedCount)}
              tone={colors.success}
              iconColor={colors.successDeep}
              accessibilityHint="Abre a lista de tarefas concluídas no período"
              onPress={() => router.push(`/report/tasks?kind=completed&period=${period}&anchor=${anchor}`)}
            />
            <StatTile
              icon="hourglass-outline"
              label="Pendentes"
              value={String(r.pendingCount)}
              tone={colors.warning}
              iconColor={colors.warningDeep}
              accessibilityHint="Abre a lista de tarefas pendentes no período"
              onPress={() => router.push(`/report/tasks?kind=pending&period=${period}&anchor=${anchor}`)}
            />
          </Row>
          {r.archivedCount > 0 ? (
            <AppText variant="caption" muted>
              {`${r.archivedCount} tarefa(s) deste período foram arquivadas (não contam como pendentes).`}
            </AppText>
          ) : null}

          <Card>
            <AppText variant="subtitle">Planejado x realizado</AppText>
            <Row style={{ justifyContent: 'space-between' }}>
              <AppText variant="caption" muted>{`Planejado: ${formatDuration(plannedSeconds)}`}</AppText>
              <AppText variant="caption" muted>{`Realizado: ${formatDuration(r.workedSeconds)}`}</AppText>
            </Row>
            <ProgressBar value={plannedSeconds ? r.workedSeconds / plannedSeconds : r.workedSeconds > 0 ? 1 : 0} label="Tempo realizado em relação ao planejado" />
            <AppText variant="caption" muted>
              {plannedSeconds === 0
                ? 'Adicione estimativas às tarefas para comparar.'
                : r.workedSeconds >= plannedSeconds
                  ? 'Você dedicou mais tempo do que o planejado.'
                  : `${Math.round((r.workedSeconds / plannedSeconds) * 100)}% do tempo planejado.`}
            </AppText>
          </Card>

          {period !== 'day' && (
            <>
              <SectionHeader title="Tempo por dia" icon="stats-chart-outline" />
              <Card>
                <View
                  style={{ flexDirection: 'row', alignItems: 'flex-end', gap: period === 'month' ? 2 : spacing.sm, height: 120 }}
                  accessible
                  accessibilityLabel={`Tempo por dia: ${r.byDay.map((d) => `${formatShortDate(d.date)} ${formatDuration(d.workedSeconds)}`).join('; ')}`}
                >
                  {r.byDay.map((d) => (
                    <View key={d.date} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                      <View
                        style={{
                          width: '100%',
                          height: Math.max(4, (d.workedSeconds / maxDay) * 96),
                          backgroundColor: d.workedSeconds ? colors.primarySoft : colors.surfaceAlt,
                          borderRadius: radius.sm,
                        }}
                      />
                      {period === 'week' ? <AppText variant="caption" muted>{weekdayShort(weekdayOf(d.date))}</AppText> : null}
                    </View>
                  ))}
                </View>
              </Card>
            </>
          )}

          <SectionHeader title="Horas por categoria" icon="pie-chart-outline" />
          {r.byCategory.length === 0 ? (
            <EmptyState icon="stopwatch-outline" title="Sem tempo registrado" message="Use o cronômetro ou o Pomodoro para ver aqui onde seu tempo foi." />
          ) : (
            <Card>
              {r.byCategory.map((c) => (
                <View key={c.categoryId ?? 'none'} style={{ gap: 4 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Row gap={6}>
                      <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c.color }} />
                      <AppText>{c.name}</AppText>
                    </Row>
                    <AppText variant="caption" muted>
                      {formatDuration(c.seconds)}
                    </AppText>
                  </Row>
                  <ProgressBar value={c.seconds / totalCat} color={c.color === '#FFFFFF' ? colors.primary : c.color} height={8} label={`${c.name}: ${formatDuration(c.seconds)}`} />
                </View>
              ))}
            </Card>
          )}

          <SectionHeader title="Hábitos" icon="repeat-outline" />
          <Card tone="mint">
            {r.habits.total === 0 ? (
              <AppText muted>Nenhum hábito planejado neste período.</AppText>
            ) : (
              <>
                <AppText variant="bodyStrong">{`${r.habits.done} de ${r.habits.total} cumpridos`}</AppText>
                <ProgressBar value={r.habits.rate} color={colors.successDeep} label="Hábitos cumpridos" />
              </>
            )}
          </Card>

          <SectionHeader title="Evolução dos objetivos" icon="flag-outline" />
          {r.goals.length === 0 ? (
            <AppText muted>Nenhum objetivo ativo.</AppText>
          ) : (
            <Card>
              {r.goals.map((g) => (
                <View key={g.id} style={{ gap: 4 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <AppText style={{ flex: 1 }} numberOfLines={1}>
                      {g.title}
                    </AppText>
                    <AppText variant="caption" muted>{`${g.percent}%`}</AppText>
                  </Row>
                  <ProgressBar value={g.percent / 100} height={8} label={`${g.title}: ${g.percent}%`} />
                </View>
              ))}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}
