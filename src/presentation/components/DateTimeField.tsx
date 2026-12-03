import DateTimePicker from '@react-native-community/datetimepicker';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { combine, formatLongDate, parseDateKey, toDateKey, toTimeOfDay } from '@/core/dates';

import { useColors } from '../theme/theme';
import { MIN_TOUCH, radius, spacing } from '../theme/tokens';
import { AppText } from './ui/AppText';
import { Button, Field } from './ui/primitives';

interface Props {
  label: string;
  mode: 'date' | 'time';
  /** 'YYYY-MM-DD' (date) ou 'HH:mm' (time). */
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
  allowClear?: boolean;
  error?: string | null;
  hint?: string;
  minimumDate?: Date;
}

/** Campo de data ou horário com o seletor nativo do sistema. */
export function DateTimeField({ label, mode, value, onChange, placeholder, allowClear = true, error, hint, minimumDate }: Props) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const current = value
    ? mode === 'date'
      ? parseDateKey(value)
      : combine(toDateKey(new Date()), value)
    : new Date();
  const display = value ? (mode === 'date' ? formatLongDate(value) : value) : (placeholder ?? (mode === 'date' ? 'Sem data' : 'Sem horário'));

  const handleValue = (_: unknown, date: Date) => {
    if (Platform.OS === 'android') setOpen(false);
    onChange(mode === 'date' ? toDateKey(date) : toTimeOfDay(date));
  };

  return (
    <Field label={label} error={error} hint={hint}>
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        <Pressable
          onPress={() => setOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${display}`}
          accessibilityHint="Abre o seletor"
          style={({ pressed }) => [
            styles.field,
            { borderColor: colors.border, backgroundColor: colors.surface },
            error ? { borderColor: colors.danger } : null,
            pressed && { opacity: 0.7 },
          ]}
        >
          <Ionicons name={mode === 'date' ? 'calendar-outline' : 'time-outline'} size={18} color={colors.primary} />
          <AppText muted={!value} style={{ flex: 1 }}>
            {display}
          </AppText>
        </Pressable>
        {allowClear && value ? (
          <Pressable onPress={() => onChange(null)} accessibilityRole="button" accessibilityLabel={`Limpar ${label}`} hitSlop={8} style={styles.clear}>
            <Ionicons name="close-circle" size={22} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {open && (
        <View>
          <DateTimePicker
            value={current}
            mode={mode}
            is24Hour
            display={Platform.OS === 'ios' ? (mode === 'date' ? 'inline' : 'spinner') : 'default'}
            minimumDate={minimumDate}
            onValueChange={handleValue}
            onDismiss={() => setOpen(false)}
            accentColor={colors.primary}
            locale="pt-BR"
          />
          {Platform.OS === 'ios' ? <Button label="Pronto" onPress={() => setOpen(false)} small variant="secondary" /> : null}
        </View>
      )}
    </Field>
  );
}

const styles = StyleSheet.create({
  field: {
    flex: 1,
    minHeight: MIN_TOUCH,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  clear: { minWidth: 36, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
});
