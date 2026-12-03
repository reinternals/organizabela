import { Text, type TextProps } from 'react-native';

import { useColors } from '../../theme/theme';
import { typography } from '../../theme/tokens';

export type TextVariant = keyof typeof typography;

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  color?: string;
  muted?: boolean;
  center?: boolean;
}

/** Texto padrão do design system (escala tipográfica e cores com bom contraste). */
export function AppText({ variant = 'body', color, muted, center, style, ...rest }: AppTextProps) {
  const colors = useColors();
  return (
    <Text
      maxFontSizeMultiplier={1.6}
      style={[
        typography[variant],
        { color: color ?? (muted ? colors.textMuted : colors.text) },
        center && { textAlign: 'center' },
        style,
      ]}
      {...rest}
    />
  );
}
