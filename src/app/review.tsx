import { useState } from 'react';

import { formatDuration, formatLongDate, toDateKey } from '@/core/dates';
import type { DailyReview } from '@/domain/types';
import { StatTile } from '@/presentation/components/StatTile';
import { AppText } from '@/presentation/components/ui/AppText';
import { Button, Card, ChipGroup, Row, Screen, TextField } from '@/presentation/components/ui/primitives';
import { ErrorState, LoadingState, SuccessBanner } from '@/presentation/components/ui/states';
import { useMutation, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';

const MOODS = [
  { value: 1, label: '😣' },
  { value: 2, label: '😕' },
  { value: 3, label: '😐' },
  { value: 4, label: '🙂' },
  { value: 5, label: '🥰' },
];

/** Revisão diária: conquistas do dia, humor e anotações (tabela daily_reviews). */
export default function Review() {
  const colors = useColors();
  const [date] = useState(() => toDateKey(new Date()));
  const { data, error, loading, reload } = useQuery(async (s) => ({
    review: await s.reviews.get(date),
    report: await s.reports.build('day', date),
  }), [date]);

  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error || !data) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;
  const r = data.report;

  return (
    <Screen edges={['bottom']}>
      <AppText variant="subtitle">{formatLongDate(date)}</AppText>
      <Row style={{ flexWrap: 'wrap' }}>
        <StatTile icon="checkmark-done-outline" label="Concluídas" value={String(r.completedCount)} tone={colors.success} iconColor={colors.successDeep} />
        <StatTile icon="hourglass-outline" label="Pendentes" value={String(r.pendingCount)} tone={colors.warning} iconColor={colors.warningDeep} />
        <StatTile icon="stopwatch-outline" label="Tempo dedicado" value={formatDuration(r.workedSeconds)} />
      </Row>
      {r.pendingCount > 0 ? (
        <Card tone="butter">
          <AppText variant="caption">As pendentes continuam disponíveis amanhã. Se quiser, peça ao assistente para reorganizar a semana.</AppText>
        </Card>
      ) : null}
      <ReviewForm key={data.review?.id ?? 'new'} date={date} review={data.review} />
    </Screen>
  );
}

function ReviewForm({ date, review }: { date: string; review: DailyReview | null }) {
  const { run, running } = useMutation();
  const [mood, setMood] = useState<number | null>(review?.moodRating ?? null);
  const [notes, setNotes] = useState(review?.notes ?? '');
  const [saved, setSaved] = useState(false);
  return (
    <>
      <Card>
        <AppText variant="bodyStrong">Como foi o seu dia?</AppText>
        <ChipGroup options={MOODS} value={mood} onChange={setMood} />
        <TextField label="Anotações (opcional)" value={notes} onChangeText={setNotes} multiline placeholder="O que deu certo? O que pode ser mais leve amanhã?" maxLength={4000} />
        <Button
          label="Salvar revisão"
          icon="moon"
          loading={running}
          onPress={async () => {
            const ok = await run((s) => s.reviews.save(date, { notes, moodRating: mood }));
            if (ok) setSaved(true);
          }}
        />
      </Card>
      {saved ? <SuccessBanner message="Revisão salva. Descanse bem! 🌙" /> : null}
    </>
  );
}
