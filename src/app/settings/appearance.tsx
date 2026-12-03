import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import {
  checkThemeContrast,
  DEFAULT_THEME_COLORS,
  normalizeHex,
  resolveThemeColors,
  THEME_COLOR_META,
  THEME_GROUP_LABEL,
  THEME_SWATCHES,
  type ThemeColorGroup,
} from '@/domain/appearance/theme';
import type { ThemeColorKey } from '@/domain/types';
import { AppText } from '@/presentation/components/ui/AppText';
import { Button, Card, Row, Screen, SectionHeader, TextField } from '@/presentation/components/ui/primitives';
import { ErrorState, LoadingState, SuccessBanner } from '@/presentation/components/ui/states';
import { confirm, useMutation, useQuery } from '@/presentation/hooks/data';
import { useColors, useThemeStore } from '@/presentation/theme/theme';
import { radius, spacing } from '@/presentation/theme/tokens';

type Palette = Record<ThemeColorKey, string>;

const GROUPS = Object.keys(THEME_GROUP_LABEL) as ThemeColorGroup[];

/** Só o que difere da paleta original é salvo. */
function toOverrides(p: Palette): Partial<Palette> {
  const out: Partial<Palette> = {};
  for (const key of Object.keys(p) as ThemeColorKey[]) if (p[key] !== DEFAULT_THEME_COLORS[key]) out[key] = p[key];
  return out;
}

/** Configurações › Aparência: personalização das cores com prévia e verificação de contraste. */
export default function Appearance() {
  const { data, error, loading, reload } = useQuery((s) => s.profile.getProfile());
  if (loading && !data) return <Screen edges={[]}><LoadingState /></Screen>;
  if (error || !data) return <Screen edges={[]}><ErrorState error={error} onRetry={reload} /></Screen>;
  return <AppearanceEditor key={data.updatedAt} saved={resolveThemeColors(data.preferences.appearance.colors)} />;
}

function AppearanceEditor({ saved }: { saved: Palette }) {
  const colors = useColors();
  const applyTheme = useThemeStore((s) => s.apply);
  const { run, running } = useMutation();
  const [draft, setDraft] = useState<Palette>(saved);
  const [open, setOpen] = useState<ThemeColorKey | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const issues = checkThemeContrast(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const isDefault = Object.keys(toOverrides(draft)).length === 0;

  const setColor = (key: ThemeColorKey, value: string) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async (palette: Palette, okMessage: string) => {
    const overrides = toOverrides(palette);
    const ok = await run((s) => s.profile.updateAppearance(overrides));
    if (ok) {
      applyTheme(overrides);
      setMessage(okMessage);
      setTimeout(() => setMessage(null), 3000);
    }
  };

  return (
    <Screen edges={['bottom']}>
      {message ? <SuccessBanner message={message} /> : null}
      <AppText muted>
        Escolha as cores do app. A prévia mostra o resultado antes de aplicar; as cores ficam salvas no aparelho.
      </AppText>

      <SectionHeader title="Prévia" icon="eye-outline" />
      <ThemePreview palette={draft} />

      {issues.length > 0 ? (
        <Card tone="butter" accessibilityLabel="Problemas de contraste">
          <Row>
            <Ionicons name="alert-circle-outline" size={18} color={colors.warningDeep} />
            <AppText variant="bodyStrong" style={{ flex: 1 }}>Ajuste para manter a leitura confortável</AppText>
          </Row>
          {issues.map((i) => (
            <AppText key={`${i.foreground}-${i.background}`} variant="caption">{`• ${i.message}`}</AppText>
          ))}
        </Card>
      ) : null}

      {GROUPS.map((group) => (
        <View key={group} style={{ gap: spacing.sm }}>
          <SectionHeader title={THEME_GROUP_LABEL[group]} />
          <Card>
            {THEME_COLOR_META.filter((m) => m.group === group).map((meta) => (
              <ColorRow
                key={meta.key}
                label={meta.label}
                hint={meta.hint}
                value={draft[meta.key]}
                swatches={THEME_SWATCHES[group]}
                expanded={open === meta.key}
                hasIssue={issues.some((i) => i.foreground === meta.key || i.background === meta.key)}
                onToggle={() => setOpen(open === meta.key ? null : meta.key)}
                onChange={(v) => setColor(meta.key, v)}
              />
            ))}
          </Card>
        </View>
      ))}

      <Card>
        <Button
          label="Aplicar cores"
          icon="checkmark-circle-outline"
          onPress={() => save(draft, 'Cores aplicadas em todo o app.')}
          disabled={!dirty || issues.length > 0}
          loading={running}
          accessibilityHint={issues.length > 0 ? 'Corrija o contraste antes de aplicar' : undefined}
        />
        <Button label="Descartar alterações" icon="close-outline" variant="secondary" onPress={() => setDraft(saved)} disabled={!dirty} />
        <Button
          label="Restaurar paleta original"
          icon="refresh-outline"
          variant="ghost"
          disabled={isDefault && !dirty && Object.keys(toOverrides(saved)).length === 0}
          onPress={async () => {
            if (!(await confirm('Restaurar a paleta original?', 'Todas as cores voltam ao padrão do Organizabela.', 'Restaurar'))) return;
            setDraft(DEFAULT_THEME_COLORS);
            await save(DEFAULT_THEME_COLORS, 'Paleta original restaurada.');
          }}
        />
      </Card>
    </Screen>
  );
}

function ColorRow({
  label,
  hint,
  value,
  swatches,
  expanded,
  hasIssue,
  onToggle,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  swatches: string[];
  expanded: boolean;
  hasIssue: boolean;
  onToggle: () => void;
  onChange: (v: string) => void;
}) {
  const colors = useColors();
  const [hex, setHex] = useState(value);
  const [hexError, setHexError] = useState<string | null>(null);
  return (
    <View style={{ gap: spacing.sm }}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${label}: ${value}${hasIssue ? ', contraste insuficiente' : ''}`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, opacity: pressed ? 0.7 : 1 })}
      >
        <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: value, borderWidth: 1.5, borderColor: colors.border }} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText variant="bodyStrong">{label}</AppText>
          <AppText variant="caption" muted>{`${hint} · ${value}`}</AppText>
        </View>
        {hasIssue ? <Ionicons name="alert-circle" size={18} color={colors.warningDeep} /> : null}
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </Pressable>
      {expanded ? (
        <View style={{ gap: spacing.sm, paddingBottom: spacing.sm }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {swatches.map((s) => {
              const selected = s.toUpperCase() === value.toUpperCase();
              return (
                <Pressable
                  key={s}
                  onPress={() => {
                    onChange(s);
                    setHex(s);
                    setHexError(null);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Cor ${s}`}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: radius.pill,
                    backgroundColor: s,
                    borderWidth: selected ? 3 : 1.5,
                    borderColor: selected ? colors.text : colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                />
              );
            })}
          </View>
          <TextField
            label="Código da cor (#RRGGBB)"
            value={hex}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={7}
            error={hexError}
            onChangeText={(t) => {
              setHex(t);
              const n = normalizeHex(t);
              if (n && t.replace('#', '').length === 6) {
                setHexError(null);
                onChange(n);
              } else {
                setHexError(t.length >= 6 ? 'Use o formato #RRGGBB, por exemplo #F8CDE0.' : null);
              }
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

/** Miniatura da interface desenhada com as cores do rascunho (antes de aplicar). */
function ThemePreview({ palette: p }: { palette: Palette }) {
  return (
    <View
      accessible
      accessibilityLabel="Prévia das cores escolhidas"
      style={{ borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: p.border, backgroundColor: p.background }}
    >
      <View style={{ padding: spacing.md, gap: spacing.sm }}>
        <AppText variant="subtitle" color={p.text}>Bom dia, Isabela ✨</AppText>
        <AppText variant="caption" color={p.textMuted}>3 de 5 tarefas concluídas</AppText>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: p.surfaceAlt, overflow: 'hidden' }}>
          <View style={{ width: '60%', height: 8, backgroundColor: p.primary }} />
        </View>
        <View style={{ backgroundColor: p.surface, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs, borderWidth: 1, borderColor: p.border }}>
          <AppText variant="bodyStrong" color={p.text}>Estudo de japonês</AppText>
          <AppText variant="caption" color={p.textMuted}>09:15 · 30 min</AppText>
          <View style={{ alignSelf: 'flex-start', backgroundColor: p.accent, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 }}>
            <AppText variant="caption" color={p.accentDeep} style={{ fontWeight: '700' }}>2/53</AppText>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <View style={{ backgroundColor: p.primary, borderRadius: radius.pill, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            <AppText variant="bodyStrong" color={p.textOnPrimary}>Principal</AppText>
          </View>
          <View style={{ backgroundColor: p.surface, borderColor: p.primarySoft, borderWidth: 1.5, borderRadius: radius.pill, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            <AppText variant="bodyStrong" color={p.primary}>Secundário</AppText>
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', backgroundColor: p.tabBar, borderTopWidth: 1, borderTopColor: p.border, paddingVertical: spacing.sm }}>
        {(['home', 'calendar-outline', 'timer-outline', 'flag-outline', 'bar-chart-outline'] as const).map((icon, i) => (
          <View key={icon} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
            <Ionicons name={icon} size={18} color={i === 0 ? p.tabActive : p.tabInactive} />
            <AppText variant="caption" color={i === 0 ? p.tabActive : p.tabInactive} style={{ fontSize: 10 }}>
              {['Início', 'Rotina', 'Foco', 'Metas', 'Relat.'][i]}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}
