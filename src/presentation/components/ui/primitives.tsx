import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useColors } from '../../theme/theme';
import { cardTones, MIN_TOUCH, radius, shadow, spacing } from '../../theme/tokens';
import { AppText } from './AppText';

export type IconName = ComponentProps<typeof Ionicons>['name'];

// ------------------------------------------------------------------ Screen

export function Screen({
  children,
  scroll = true,
  padded = true,
  edges = ['top'],
  refreshControl,
  footer,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  edges?: ('top' | 'bottom')[];
  refreshControl?: ComponentProps<typeof ScrollView>['refreshControl'];
  footer?: ReactNode;
}) {
  const colors = useColors();
  const content = padded ? styles.padded : undefined;
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} edges={edges}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[content, styles.scrollContent]}
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, content]}>{children}</View>
      )}
      {footer}
    </SafeAreaView>
  );
}

// ------------------------------------------------------------------ Card

export function Card({
  children,
  style,
  tone = 'surface',
  onPress,
  accessibilityLabel,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: 'surface' | 'pink' | 'lavender' | 'sky' | 'butter' | 'mint';
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const colors = useColors();
  const bg = tone === 'surface' ? colors.surface : cardTones[tone];
  const body = <View style={[styles.card, { backgroundColor: bg }, style]}>{children}</View>;
  if (!onPress) return body;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}
    >
      {body}
    </Pressable>
  );
}

// ------------------------------------------------------------------ Button

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  small,
  style,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}) {
  const colors = useColors();
  const v = {
    primary: { bg: colors.primary, fg: colors.textOnPrimary, border: colors.primary },
    secondary: { bg: colors.surface, fg: colors.primary, border: colors.primarySoft },
    ghost: { bg: 'transparent', fg: colors.primary, border: 'transparent' },
    danger: { bg: colors.dangerSoft, fg: colors.danger, border: colors.dangerSoft },
  }[variant];
  const isDisabled = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: v.bg, borderColor: v.border },
        pressed && { opacity: 0.8 },
        isDisabled && { opacity: 0.5 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={small ? 16 : 18} color={v.fg} />}
          {/* O rótulo pode encolher e quebrar linha: nunca é cortado em telas estreitas. */}
          <AppText
            variant={small ? 'caption' : 'bodyStrong'}
            color={v.fg}
            style={[styles.buttonLabel, small && { fontWeight: '600' }]}
            maxFontSizeMultiplier={1.6}
          >
            {label}
          </AppText>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  color,
  size = 22,
  background,
}: {
  icon: IconName;
  onPress: () => void;
  label: string;
  color?: string;
  size?: number;
  background?: string;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [styles.iconButton, background ? { backgroundColor: background } : null, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={size} color={color ?? colors.primary} />
    </Pressable>
  );
}

// ------------------------------------------------------------------ Form

export function Field({ label, error, hint, children }: { label: string; error?: string | null; hint?: string; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ gap: spacing.xs }}>
      <AppText variant="caption" style={{ fontWeight: '600' }}>
        {label}
      </AppText>
      {children}
      {error ? (
        <AppText variant="caption" color={colors.danger} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption" muted>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

export function TextField({
  label,
  error,
  hint,
  ...input
}: TextInputProps & { label: string; error?: string | null; hint?: string }) {
  const colors = useColors();
  return (
    <Field label={label} error={error} hint={hint}>
      <TextInput
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        style={[styles.input, { borderColor: colors.border, backgroundColor: colors.surface, color: colors.text }, input.multiline && { minHeight: 88, textAlignVertical: 'top' }, error ? { borderColor: colors.danger } : null]}
        {...input}
      />
    </Field>
  );
}

export function ToggleRow({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      style={styles.toggleRow}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyStrong">{label}</AppText>
        {description ? (
          <AppText variant="caption" muted>
            {description}
          </AppText>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.primarySoft, false: colors.border }}
        thumbColor={value ? colors.primary : '#FFFFFF'}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  color,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  color?: string;
  icon?: IconName;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: selected ? (color ?? colors.primarySoft) : colors.surface, borderColor: selected ? 'transparent' : colors.border },
        pressed && { opacity: 0.75 },
      ]}
    >
      {icon && <Ionicons name={icon} size={14} color={colors.text} />}
      <AppText variant="caption" style={{ fontWeight: selected ? '700' : '500', flexShrink: 1 }}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function ChipGroup<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; color?: string }[];
  value: T | null;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.chipGroup}>
      {options.map((o) => (
        <Chip key={String(o.value)} label={o.label} color={o.color} selected={o.value === value} onPress={() => onChange(o.value)} />
      ))}
    </View>
  );
}

export function MultiChipGroup<T extends string | number>({
  options,
  values,
  onChange,
}: {
  options: { value: T; label: string }[];
  values: T[];
  onChange: (v: T[]) => void;
}) {
  return (
    <View style={styles.chipGroup}>
      {options.map((o) => {
        const selected = values.includes(o.value);
        return (
          <Chip
            key={String(o.value)}
            label={o.label}
            selected={selected}
            onPress={() => onChange(selected ? values.filter((v) => v !== o.value) : [...values, o.value])}
          />
        );
      })}
    </View>
  );
}

// ------------------------------------------------------------------ Feedback

export function ProgressBar({ value, color, height = 10, label }: { value: number; color?: string; height?: number; label?: string }) {
  const colors = useColors();
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}
      style={[styles.progressTrack, { height, borderRadius: height, backgroundColor: colors.surfaceAlt }]}
    >
      <View style={{ width: `${pct * 100}%`, height, borderRadius: height, backgroundColor: color ?? colors.primary }} />
    </View>
  );
}

export function SectionHeader({ title, action, icon }: { title: string; action?: { label: string; onPress: () => void }; icon?: IconName }) {
  const colors = useColors();
  return (
    <View style={styles.sectionHeader}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flex: 1 }}>
        {icon && <Ionicons name={icon} size={16} color={colors.primary} />}
        <AppText variant="subtitle" accessibilityRole="header" style={{ flexShrink: 1 }}>
          {title}
        </AppText>
      </View>
      {action && <Button label={action.label} onPress={action.onPress} variant="ghost" small />}
    </View>
  );
}

export function Badge({ label, bg, fg, icon }: { label: string; bg?: string; fg?: string; icon?: IconName }) {
  const colors = useColors();
  const fore = fg ?? colors.text;
  return (
    <View style={[styles.badge, { backgroundColor: bg ?? colors.surfaceAlt }]}>
      {icon && <Ionicons name={icon} size={12} color={fore} />}
      <AppText variant="caption" color={fore} style={{ fontWeight: '600', fontSize: 12, flexShrink: 1 }}>
        {label}
      </AppText>
    </View>
  );
}

/** Pequeno ornamento decorativo (estrelinhas/coração), escondido de leitores de tela. */
export function Sparkle({ kind = 'sparkles', color, size = 14 }: { kind?: 'sparkles' | 'heart' | 'star' | 'flower'; color?: string; size?: number }) {
  const colors = useColors();
  const name: IconName = { sparkles: 'sparkles', heart: 'heart', star: 'star', flower: 'flower' }[kind] as IconName;
  return <Ionicons name={name} size={size} color={color ?? colors.primary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}

export function Divider() {
  const colors = useColors();
  return <View style={{ height: 1, backgroundColor: colors.border, marginVertical: spacing.sm }} />;
}

export function Row({ children, gap = spacing.sm, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function Stack({ children, gap = spacing.md, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ gap }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  padded: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  scrollContent: { paddingBottom: spacing.xxxl, gap: spacing.lg },
  card: { borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, ...shadow.card },
  button: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    maxWidth: '100%',
  },
  buttonSmall: { minHeight: 36, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  buttonLabel: { flexShrink: 1, textAlign: 'center' },
  iconButton: { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  input: {
    minHeight: MIN_TOUCH,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 15,
  },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: MIN_TOUCH, paddingVertical: spacing.xs },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    minHeight: 36,
    maxWidth: '100%',
    borderRadius: radius.pill,
    borderWidth: 1.5,
  },
  chipGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  progressTrack: { overflow: 'hidden', width: '100%' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start', maxWidth: '100%' },
});
