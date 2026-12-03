import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { weekdayShort } from '@/core/dates';
import { DEFAULT_CATEGORIES } from '@/domain/user/defaults';
import { ROUTINE_KIND_LABEL, type RoutineItemKind } from '@/domain/types';
import { DateTimeField } from '@/presentation/components/DateTimeField';
import { AppText } from '@/presentation/components/ui/AppText';
import {
  Button,
  Card,
  Chip,
  ChipGroup,
  IconButton,
  MultiChipGroup,
  ProgressBar,
  Row,
  Screen,
  Sparkle,
  Stack,
  TextField,
  ToggleRow,
} from '@/presentation/components/ui/primitives';
import { useMutation } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: d, label: weekdayShort(d) }));

interface Block {
  title: string;
  kind: RoutineItemKind;
  startTime: string;
  endTime: string;
  weekdays: number[];
}

const STEPS = ['Boas-vindas', 'Seu dia', 'Categorias', 'Horários fixos', 'Lembretes'];

/** Onboarding e perfil local (spec §6.1): nenhum cadastro remoto. */
export default function Onboarding() {
  const colors = useColors();
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [wakeTime, setWakeTime] = useState<string | null>('07:00');
  const [dayEndTime, setDayEndTime] = useState<string | null>('22:00');
  const [workDays, setWorkDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES.map((c) => c.name));
  const [custom, setCustom] = useState('');
  const [customList, setCustomList] = useState<string[]>([]);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [draft, setDraft] = useState<Block>({ title: '', kind: 'commitment', startTime: '09:00', endTime: '18:00', weekdays: [1, 2, 3, 4, 5] });
  const [notifications, setNotifications] = useState(true);
  const [reviewTime, setReviewTime] = useState<string | null>('21:00');
  const [error, setError] = useState<string | null>(null);
  const { run, running } = useMutation();

  const next = () => {
    setError(null);
    if (step === 0 && !name.trim()) return setError('Como podemos te chamar?');
    if (step === 1) {
      if (!wakeTime || !dayEndTime) return setError('Defina os dois horários.');
      if (wakeTime === dayEndTime) return setError('O fim do dia precisa ser diferente do horário de acordar.');
      if (workDays.length === 0) return setError('Escolha pelo menos um dia.');
    }
    setStep((s) => s + 1);
  };

  const addBlock = () => {
    if (!draft.title.trim()) return setError('Dê um nome ao horário fixo.');
    if (draft.endTime <= draft.startTime) return setError('O fim precisa ser depois do início.');
    if (draft.weekdays.length === 0) return setError('Escolha pelo menos um dia.');
    setError(null);
    setBlocks((b) => [...b, { ...draft, title: draft.title.trim() }]);
    setDraft({ ...draft, title: '' });
  };

  const finish = async () => {
    const user = await run(async (s) => {
      const created = await s.profile.completeOnboarding({
        name,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo',
        wakeTime: wakeTime!,
        dayEndTime: dayEndTime!,
        workDays,
        categories,
        customCategories: customList,
        fixedBlocks: blocks,
        notificationsEnabled: notifications,
        dailyReviewTime: reviewTime ?? '21:00',
      });
      if (notifications) {
        await s.notifications.requestPermission();
        await s.notifications.syncReviews();
      }
      return created;
    });
    if (user) router.replace('/(tabs)');
  };

  return (
    <Screen
      edges={['top', 'bottom']}
      footer={
        <View style={{ padding: spacing.lg, gap: spacing.sm, backgroundColor: colors.background }}>
          {error ? (
            <AppText color={colors.danger} center accessibilityLiveRegion="polite">
              {error}
            </AppText>
          ) : null}
          <Row>
            {step > 0 ? <Button label="Voltar" variant="secondary" onPress={() => setStep((s) => s - 1)} style={{ flex: 1 }} /> : null}
            {step < STEPS.length - 1 ? (
              <Button label="Continuar" onPress={next} style={{ flex: 2 }} />
            ) : (
              <Button label="Começar" icon="sparkles" onPress={finish} loading={running} style={{ flex: 2 }} />
            )}
          </Row>
        </View>
      }
    >
      <Stack gap={spacing.sm}>
        <AppText variant="overline" color={colors.primary}>
          {`PASSO ${step + 1} DE ${STEPS.length} · ${STEPS[step]!.toUpperCase()}`}
        </AppText>
        <ProgressBar value={(step + 1) / STEPS.length} height={6} label="Progresso do cadastro" />
      </Stack>

      {step === 0 && (
        <Stack>
          <Row>
            <Sparkle kind="heart" size={22} />
            <Sparkle kind="sparkles" size={18} color={colors.accentDeep} />
          </Row>
          <AppText variant="display">Oi! Vamos organizar seus dias com leveza.</AppText>
          <AppText muted>
            Tudo fica guardado neste aparelho — não precisa de conta nem internet. O app se adapta à sua rotina, não o contrário.
          </AppText>
          <TextField label="Como podemos te chamar?" value={name} onChangeText={setName} placeholder="Seu nome" autoFocus maxLength={80} />
        </Stack>
      )}

      {step === 1 && (
        <Stack>
          <AppText variant="title">Como é o seu dia?</AppText>
          <AppText muted>Usamos esses horários para sugerir planos realistas.</AppText>
          <DateTimeField label="Costumo acordar às" mode="time" value={wakeTime} onChange={setWakeTime} allowClear={false} />
          <DateTimeField label="Encerro o dia às" mode="time" value={dayEndTime} onChange={setDayEndTime} allowClear={false} />
          <AppText variant="caption" style={{ fontWeight: '600' }}>
            Dias ativos da semana
          </AppText>
          <MultiChipGroup options={WEEKDAYS} values={workDays} onChange={setWorkDays} />
        </Stack>
      )}

      {step === 2 && (
        <Stack>
          <AppText variant="title">Categorias</AppText>
          <AppText muted>Escolha as áreas da sua vida que quer acompanhar. Dá para mudar depois.</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {DEFAULT_CATEGORIES.map((c) => {
              const selected = categories.includes(c.name);
              return (
                <Chip
                  key={c.name}
                  label={c.name}
                  color={c.color}
                  selected={selected}
                  onPress={() => setCategories(selected ? categories.filter((x) => x !== c.name) : [...categories, c.name])}
                />
              );
            })}
            {customList.map((c) => (
              <Chip key={c} label={c} selected icon="close" onPress={() => setCustomList(customList.filter((x) => x !== c))} />
            ))}
          </View>
          <Row>
            <View style={{ flex: 1 }}>
              <TextField label="Criar outra categoria" value={custom} onChangeText={setCustom} placeholder="Ex.: Casa" maxLength={40} />
            </View>
            <IconButton
              icon="add-circle"
              label="Adicionar categoria"
              size={32}
              onPress={() => {
                const v = custom.trim();
                if (v && !customList.includes(v)) setCustomList([...customList, v]);
                setCustom('');
              }}
            />
          </Row>
        </Stack>
      )}

      {step === 3 && (
        <Stack>
          <AppText variant="title">Horários fixos</AppText>
          <AppText muted>
            Trabalho, aulas, refeições… O assistente nunca move esses compromissos sem você pedir. Pode pular esta etapa.
          </AppText>
          {blocks.map((b, i) => (
            <Card key={`${b.title}-${i}`} tone="sky">
              <Row>
                <View style={{ flex: 1 }}>
                  <AppText variant="bodyStrong">{b.title}</AppText>
                  <AppText variant="caption" muted>
                    {`${ROUTINE_KIND_LABEL[b.kind]} · ${b.startTime}–${b.endTime} · ${b.weekdays.map(weekdayShort).join(', ')}`}
                  </AppText>
                </View>
                <IconButton icon="trash-outline" label={`Remover ${b.title}`} onPress={() => setBlocks(blocks.filter((_, j) => j !== i))} />
              </Row>
            </Card>
          ))}
          <Card>
            <TextField label="Nome" value={draft.title} onChangeText={(t) => setDraft({ ...draft, title: t })} placeholder="Ex.: Trabalho" />
            <ChipGroup
              options={(['commitment', 'meal', 'rest', 'activity'] as RoutineItemKind[]).map((k) => ({ value: k, label: ROUTINE_KIND_LABEL[k] }))}
              value={draft.kind}
              onChange={(kind) => setDraft({ ...draft, kind })}
            />
            <Row>
              <View style={{ flex: 1 }}>
                <DateTimeField label="Início" mode="time" value={draft.startTime} onChange={(v) => v && setDraft({ ...draft, startTime: v })} allowClear={false} />
              </View>
              <View style={{ flex: 1 }}>
                <DateTimeField label="Fim" mode="time" value={draft.endTime} onChange={(v) => v && setDraft({ ...draft, endTime: v })} allowClear={false} />
              </View>
            </Row>
            <MultiChipGroup options={WEEKDAYS} values={draft.weekdays} onChange={(weekdays) => setDraft({ ...draft, weekdays })} />
            <Button label="Adicionar horário fixo" icon="add" variant="secondary" onPress={addBlock} />
          </Card>
        </Stack>
      )}

      {step === 4 && (
        <Stack>
          <AppText variant="title">Lembretes</AppText>
          <AppText muted>
            Avisos de tarefas, hábitos e revisões. Se preferir sem notificações, tudo continua funcionando normalmente.
          </AppText>
          <Card>
            <ToggleRow label="Quero receber lembretes" value={notifications} onChange={setNotifications} />
            {notifications ? (
              <DateTimeField label="Revisão diária às" mode="time" value={reviewTime} onChange={setReviewTime} allowClear={false} />
            ) : null}
          </Card>
          <Card tone="butter">
            <AppText variant="caption">
              {`Pronto, ${name.trim() || 'você'}! Seu dia vai de ${wakeTime} às ${dayEndTime}, com ${categories.length + customList.length} categorias e ${blocks.length} horário(s) fixo(s).`}
            </AppText>
          </Card>
        </Stack>
      )}
    </Screen>
  );
}
