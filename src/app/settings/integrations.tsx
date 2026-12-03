import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';

import { MODE_LABEL } from '@/core/config/appConfig';
import { AppText } from '@/presentation/components/ui/AppText';
import { Badge, Button, Card, Row, Screen, SectionHeader } from '@/presentation/components/ui/primitives';
import { ErrorState, LoadingState } from '@/presentation/components/ui/states';
import { useMutation, useQuery } from '@/presentation/hooks/data';
import { useColors } from '@/presentation/theme/theme';
import type { AppColors } from '@/presentation/theme/tokens';

const stateStyle = (colors: AppColors) => ({
  available: { label: 'Conectada', bg: colors.success, fg: colors.successDeep, icon: 'checkmark-circle' as const },
  disabled: { label: 'Desativada', bg: colors.surfaceAlt, fg: colors.textMuted, icon: 'remove-circle-outline' as const },
  unavailable: { label: 'Indisponível', bg: colors.warning, fg: colors.warningDeep, icon: 'cloud-offline-outline' as const },
});

/** Integrações opcionais (spec §3 e §6.10–6.12). Nenhuma é necessária para usar o app. */
export default function Integrations() {
  const colors = useColors();
  const { data, error, loading, reload } = useQuery(async (s) => ({
    mode: s.integrations.mode,
    warnings: s.integrations.warnings,
    list: s.integrations.list(),
    pending: await s.integrations.pendingChanges(),
    last: s.integrations.lastSyncResult,
  }));
  const { run, running } = useMutation();
  const [result, setResult] = useState<string | null>(null);

  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error || !data) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;

  return (
    <Screen edges={['bottom']}>
      <Card tone="sky">
        <Row>
          <Ionicons name="phone-portrait-outline" size={20} color={colors.infoDeep} />
          <AppText variant="subtitle">{`Modo: ${MODE_LABEL[data.mode]}`}</AppText>
        </Row>
        <AppText variant="caption">
          Rotina, tarefas, cronômetro, metas, relatórios, assistente local e lembretes funcionam sem internet e sem nenhuma conta. As integrações abaixo são complementos opcionais.
        </AppText>
      </Card>

      {data.warnings.length > 0 && (
        <Card tone="butter">
          <AppText variant="bodyStrong">Avisos de configuração</AppText>
          {data.warnings.map((w) => (
            <AppText key={w} variant="caption">{`• ${w}`}</AppText>
          ))}
        </Card>
      )}

      {data.list.map((i) => {
        const st = stateStyle(colors)[i.status.state];
        return (
          <Card key={i.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <AppText variant="bodyStrong" style={{ flex: 1 }}>
                {i.label}
              </AppText>
              <Badge label={st.label} icon={st.icon} bg={st.bg} fg={st.fg} />
            </Row>
            <AppText variant="caption" muted>
              {i.description}
            </AppText>
            {i.status.state !== 'available' ? <AppText variant="caption">{i.status.reason}</AppText> : null}
            {i.id === 'telegram' && i.status.state === 'available' ? (
              <Button
                label="Enviar mensagem de teste"
                small
                variant="secondary"
                loading={running}
                onPress={async () => {
                  const r = await run((s) => s.integrations.sendTestMessage());
                  if (r) setResult(r.message);
                }}
              />
            ) : null}
          </Card>
        );
      })}

      <SectionHeader title="Sincronização" icon="sync-outline" />
      <Card>
        <AppText variant="caption">{`${data.pending} alteração(ões) registradas localmente.`}</AppText>
        {data.last ? <AppText variant="caption" muted>{data.last.message}</AppText> : null}
        <Button
          label="Sincronizar agora"
          icon="sync"
          small
          variant="secondary"
          loading={running}
          onPress={async () => {
            const r = await run((s) => s.integrations.syncNow());
            if (r) setResult(r.message);
          }}
        />
        {result ? <AppText variant="caption" accessibilityLiveRegion="polite">{result}</AppText> : null}
      </Card>
      <AppText variant="caption" muted center>
        Para habilitar integrações, veja o arquivo INTEGRATIONS.md do projeto. Credenciais privadas nunca ficam no aplicativo.
      </AppText>
    </Screen>
  );
}
