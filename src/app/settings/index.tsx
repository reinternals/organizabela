import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable } from 'react-native';

import { MODE_LABEL } from '@/core/config/appConfig';
import { weekdayShort } from '@/core/dates';
import type { PomodoroConfig, User, UserPreferences } from '@/domain/types';
import { DateTimeField } from '@/presentation/components/DateTimeField';
import { AppText } from '@/presentation/components/ui/AppText';
import { Badge, Button, Card, ChipGroup, Divider, MultiChipGroup, Row, Screen, SectionHeader, Stack, TextField, ToggleRow } from '@/presentation/components/ui/primitives';
import { ErrorState, LoadingState, SuccessBanner } from '@/presentation/components/ui/states';
import { toUserMessage } from '@/core/errors';
import { loadSavedTheme, runAppMaintenance, useServices } from '@/presentation/AppProvider';
import { confirm, useMutation, useQuery } from '@/presentation/hooks/data';
import { useDataVersion } from '@/presentation/state/dataVersion';
import { useColors, useThemeStore } from '@/presentation/theme/theme';
import { spacing } from '@/presentation/theme/tokens';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: d, label: weekdayShort(d) }));

const PERMISSION_LABEL = {
  granted: 'Permitidas',
  denied: 'Bloqueadas no aparelho',
  undetermined: 'Ainda não pedidas',
  unsupported: 'Indisponíveis nesta plataforma',
} as const;

function NavRow({ icon, label, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, paddingVertical: spacing.xs, opacity: pressed ? 0.6 : 1 })}>
      <Ionicons name={icon} size={20} color={colors.primary} />
      <AppText style={{ flex: 1, flexShrink: 1 }}>{label}</AppText>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

function ProfileFields({ user, onSaved }: { user: User; onSaved: () => void }) {
  const { run, running } = useMutation();
  const [name, setName] = useState(user.name);
  const [wake, setWake] = useState<string | null>(user.wakeTime);
  const [end, setEnd] = useState<string | null>(user.dayEndTime);
  return (
    <>
      <TextField label="Nome" value={name} onChangeText={setName} maxLength={80} />
      <Row>
        <Stack style={{ flex: 1 }}>
          <DateTimeField label="Acordo às" mode="time" value={wake} onChange={setWake} allowClear={false} />
        </Stack>
        <Stack style={{ flex: 1 }}>
          <DateTimeField label="Encerro às" mode="time" value={end} onChange={setEnd} allowClear={false} />
        </Stack>
      </Row>
      <Button
        label="Salvar perfil"
        small
        loading={running}
        onPress={async () => {
          const ok = await run((s) => s.profile.updateProfile({ name, wakeTime: wake ?? user.wakeTime, dayEndTime: end ?? user.dayEndTime }));
          if (ok) onSaved();
        }}
      />
    </>
  );
}

function PomodoroFields({ initial, onSave }: { initial: PomodoroConfig; onSave: (p: PomodoroConfig) => Promise<void> }) {
  const [focus, setFocus] = useState(String(initial.focusMinutes));
  const [shortBreak, setShortBreak] = useState(String(initial.shortBreakMinutes));
  const [longBreak, setLongBreak] = useState(String(initial.longBreakMinutes));
  const [cycles, setCycles] = useState(String(initial.cyclesBeforeLongBreak));
  return (
    <>
      <Row>
        <Stack style={{ flex: 1 }}>
          <TextField label="Foco (min)" value={focus} onChangeText={setFocus} keyboardType="number-pad" maxLength={3} />
        </Stack>
        <Stack style={{ flex: 1 }}>
          <TextField label="Pausa (min)" value={shortBreak} onChangeText={setShortBreak} keyboardType="number-pad" maxLength={2} />
        </Stack>
      </Row>
      <Row>
        <Stack style={{ flex: 1 }}>
          <TextField label="Pausa longa (min)" value={longBreak} onChangeText={setLongBreak} keyboardType="number-pad" maxLength={3} />
        </Stack>
        <Stack style={{ flex: 1 }}>
          <TextField label="Ciclos até a longa" value={cycles} onChangeText={setCycles} keyboardType="number-pad" maxLength={2} />
        </Stack>
      </Row>
      <Row>
        <Button
          label="Salvar"
          small
          onPress={() =>
            onSave({
              focusMinutes: Number(focus) || 0,
              shortBreakMinutes: Number(shortBreak) || 0,
              longBreakMinutes: Number(longBreak) || 0,
              cyclesBeforeLongBreak: Number(cycles) || 0,
            })
          }
        />
        <Button
          label="Padrão 25/5/15"
          small
          variant="ghost"
          onPress={() => {
            setFocus('25');
            setShortBreak('5');
            setLongBreak('15');
            setCycles('4');
          }}
        />
      </Row>
    </>
  );
}

/** Configurações (spec §5.1, módulo 11). */
export default function Settings() {
  const colors = useColors();
  const { data, error, loading, reload } = useQuery(async (s) => ({
    user: await s.profile.getProfile(),
    permission: await s.notifications.permission(),
    mode: s.config.mode,
    pending: await s.integrations.pendingChanges(),
  }));
  const { run } = useMutation();
  const services = useServices();
  const bump = useDataVersion((s) => s.bump);
  const [message, setMessage] = useState<string | null>(null);
  /**
   * Preferências exibidas: atualizadas NA HORA ao tocar (atualização otimista) e gravadas no
   * SQLite em seguida. O reagendamento dos avisos roda em segundo plano e nunca segura o toggle.
   */
  const [override, setOverride] = useState<UserPreferences | null>(null);
  const overrideRef = useRef<UserPreferences | null>(null);
  const requestingPermission = useRef(false);
  // Ao voltar para a tela, mostra o que está salvo.
  useFocusEffect(
    useCallback(() => {
      overrideRef.current = null;
      setOverride(null);
    }, []),
  );

  const user = data?.user;
  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error || !user) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;
  const prefs = override ?? user.preferences;
  const n = prefs.notifications;

  const savePrefs = async (patch: Partial<UserPreferences>, resync = false) => {
    const base = overrideRef.current ?? user.preferences;
    const next = { ...base, ...patch };
    overrideRef.current = next;
    setOverride(next);
    try {
      await services.profile.updatePreferences(patch);
      bump();
      if (resync) void services.notifications.requestResync();
      return true;
    } catch (e) {
      // Falhou: volta ao que está salvo e avisa.
      overrideRef.current = null;
      setOverride(null);
      Alert.alert('Ops', toUserMessage(e));
      return false;
    }
  };

  /** Liga/desliga os lembretes. Ao ligar sem permissão, pede ao sistema (uma vez por vez). */
  const toggleReminders = async (enabled: boolean) => {
    const ok = await savePrefs({ notifications: { ...n, enabled } }, true);
    if (!ok || !enabled || data.permission === 'granted' || data.permission === 'unsupported' || requestingPermission.current) return;
    requestingPermission.current = true;
    try {
      const p = await services.notifications.requestPermission();
      if (p === 'granted') void services.notifications.requestResync();
      else flash('Sem permissão do aparelho: os lembretes ficam salvos e o app segue funcionando normalmente.');
      reload();
    } finally {
      requestingPermission.current = false;
    }
  };

  const flash = (m: string) => {
    setMessage(m);
    setTimeout(() => setMessage(null), 3000);
  };

  return (
    <Screen edges={['bottom']}>
      {message ? <SuccessBanner message={message} /> : null}

      <SectionHeader title="Perfil" icon="person-circle-outline" />
      <Card>
        <ProfileFields key={user.updatedAt} user={user} onSaved={() => flash('Perfil atualizado.')} />
        <Divider />
        <AppText variant="caption" style={{ fontWeight: '600' }}>
          Dias ativos
        </AppText>
        <MultiChipGroup options={WEEKDAYS} values={prefs.workDays} onChange={(workDays) => savePrefs({ workDays })} />
        <AppText variant="caption" style={{ fontWeight: '600' }}>
          A semana começa
        </AppText>
        <ChipGroup
          options={[
            { value: 1, label: 'Segunda' },
            { value: 0, label: 'Domingo' },
          ]}
          value={prefs.weekStartsOn}
          onChange={(v) => savePrefs({ weekStartsOn: v as 0 | 1 })}
        />
        <ToggleRow label="Sugestões no Início" value={prefs.showAssistantOnDashboard} onChange={(v) => savePrefs({ showAssistantOnDashboard: v })} />
      </Card>

      <SectionHeader title="Pomodoro" icon="nutrition-outline" />
      <Card>
        <PomodoroFields
          key={JSON.stringify(prefs.pomodoro)}
          initial={prefs.pomodoro}
          onSave={async (pomodoro) => {
            if (await savePrefs({ pomodoro })) flash('Pomodoro atualizado.');
          }}
        />
      </Card>

      <SectionHeader title="Notificações" icon="notifications-outline" />
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <AppText variant="caption">Permissão do aparelho</AppText>
          <Badge label={PERMISSION_LABEL[data.permission]} bg={data.permission === 'granted' ? colors.success : colors.warning} fg={data.permission === 'granted' ? colors.successDeep : colors.warningDeep} />
        </Row>
        {data.permission !== 'granted' && data.permission !== 'unsupported' ? (
          <Button
            label="Permitir notificações"
            small
            variant="secondary"
            onPress={async () => {
              const result = await run(async (s) => {
                const p = await s.notifications.requestPermission();
                if (p === 'granted') void s.notifications.requestResync();
                return p;
              });
              if (result === 'denied') flash('Tudo bem! O app funciona normalmente sem notificações.');
            }}
          />
        ) : null}
        <ToggleRow label="Ativar lembretes" value={n.enabled} onChange={(enabled) => void toggleReminders(enabled)} />
        {n.enabled && (
          <>
            <AppText variant="caption" style={{ fontWeight: '600' }}>
              Lembrar antes da tarefa
            </AppText>
            <ChipGroup
              options={[0, 5, 10, 15, 30, 60].map((m) => ({ value: m, label: m === 0 ? 'Não' : `${m} min` }))}
              value={n.taskReminderMinutesBefore}
              onChange={(taskReminderMinutesBefore) => savePrefs({ notifications: { ...n, taskReminderMinutesBefore } }, true)}
            />
            <ToggleRow label="Aviso de início" value={n.taskStart} onChange={(taskStart) => savePrefs({ notifications: { ...n, taskStart } }, true)} />
            <ToggleRow label="Aviso de atraso" description="Gentil, sem cobrança." value={n.taskOverdue} onChange={(taskOverdue) => savePrefs({ notifications: { ...n, taskOverdue } }, true)} />
            <ToggleRow label="Lembrete de hábitos" value={n.habitReminders} onChange={(habitReminders) => savePrefs({ notifications: { ...n, habitReminders } }, true)} />
            <ToggleRow label="Revisão diária" value={n.dailyReview.enabled} onChange={(enabled) => savePrefs({ notifications: { ...n, dailyReview: { ...n.dailyReview, enabled } } }, true)} />
            {n.dailyReview.enabled ? (
              <DateTimeField label="Horário da revisão diária" mode="time" value={n.dailyReview.time} allowClear={false} onChange={(time) => time && savePrefs({ notifications: { ...n, dailyReview: { ...n.dailyReview, time } } }, true)} />
            ) : null}
            <ToggleRow label="Revisão semanal" value={n.weeklyReview.enabled} onChange={(enabled) => savePrefs({ notifications: { ...n, weeklyReview: { ...n.weeklyReview, enabled } } }, true)} />
            {n.weeklyReview.enabled ? (
              <ChipGroup options={WEEKDAYS} value={n.weeklyReview.weekday} onChange={(weekday) => savePrefs({ notifications: { ...n, weeklyReview: { ...n.weeklyReview, weekday } } }, true)} />
            ) : null}
          </>
        )}
      </Card>

      <SectionHeader title="Personalização" icon="color-palette-outline" />
      <Card>
        <NavRow icon="color-palette-outline" label="Aparência e cores" onPress={() => router.push('/settings/appearance')} />
      </Card>

      <SectionHeader title="Organização" icon="pricetags-outline" />
      <Card>
        <NavRow icon="pricetags-outline" label="Categorias" onPress={() => router.push('/settings/categories')} />
        <NavRow icon="archive-outline" label="Tarefas arquivadas" onPress={() => router.push('/task/archived')} />
        <NavRow icon="calendar-outline" label="Rotinas" onPress={() => router.push('/routine')} />
        <NavRow icon="git-network-outline" label={`Integrações · ${MODE_LABEL[data.mode]}`} onPress={() => router.push('/settings/integrations')} />
      </Card>

      <SectionHeader title="Seus dados" icon="shield-checkmark-outline" />
      <Card>
        <AppText variant="caption" muted>
          {`Tudo fica salvo neste aparelho. ${data.pending} alteração(ões) aguardando sincronização futura.`}
        </AppText>
        <Button label="Exportar backup" icon="download-outline" variant="secondary" onPress={() => run((s) => s.data.exportToFile())} />
        <Button
          label="Restaurar backup"
          icon="cloud-upload-outline"
          variant="secondary"
          onPress={async () => {
            if (!(await confirm('Restaurar backup?', 'Os dados atuais serão substituídos pelos do arquivo escolhido.', 'Escolher arquivo', true))) return;
            const result = await run(async (s) => {
              const restored = await s.data.importFromFile();
              if (restored) {
                // Avisos agendados no aparelho não fazem parte do backup: refaz tudo a partir dos dados restaurados.
                await s.notifications.cancelAll();
                await loadSavedTheme(s);
                await runAppMaintenance(s);
                void s.notifications.requestResync();
              }
              return restored;
            });
            if (result) {
              flash(`Backup restaurado (${result.rows} registros).`);
              router.replace('/');
            }
          }}
        />
        <Button
          label="Adicionar dados de exemplo"
          icon="color-wand-outline"
          variant="ghost"
          onPress={async () => {
            if (!(await confirm('Adicionar exemplos?', 'Serão criadas algumas tarefas, uma rotina e um objetivo marcados com "(exemplo)". Você pode apagá-los quando quiser.', 'Adicionar'))) return;
            const ok = await run((s) => s.demo.create());
            if (ok) flash(`${ok.tasks} tarefas de exemplo criadas.`);
          }}
        />
        <Button
          label="Apagar todos os dados"
          icon="trash-outline"
          variant="danger"
          onPress={async () => {
            if (!(await confirm('Apagar tudo?', 'Perfil, tarefas, histórico, objetivos e relatórios serão apagados deste aparelho. Esta ação não pode ser desfeita. Considere exportar um backup antes.', 'Apagar tudo', true))) return;
            const ok = await run(async (s) => {
              await s.notifications.cancelAll();
              await s.data.deleteAll();
              useThemeStore.getState().apply({});
              return true;
            });
            if (ok) router.replace('/onboarding');
          }}
        />
      </Card>
    </Screen>
  );
}
