import { Platform } from 'react-native';

export const COLORS = {
  bg: '#FFFFFF',
  surface: '#F7F7F5',
  surfaceAlt: '#EFEFEB',
  ink: '#0B0B0B',
  inkSecondary: '#595956',
  inkMuted: '#8E8E89',
  border: '#E4E4DF',
  borderStrong: '#0B0B0B',
  inverseBg: '#0B0B0B',
  inverseInk: '#FFFFFF',
  danger: '#A61C1C',
  success: '#1D4D2B'
} as const;

export const SPACE = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48
} as const;

export const RADIUS = {
  none: 0,
  hairline: 2
} as const;

const monoFont = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'ui-monospace, SFMono-Regular, Menlo, monospace'
});

export const TYPE = {
  micro: {
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.6,
    fontWeight: '500' as const,
    textTransform: 'uppercase' as const,
    color: COLORS.inkMuted
  },
  label: {
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 1.4,
    fontWeight: '500' as const,
    textTransform: 'uppercase' as const,
    color: COLORS.ink
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '400' as const,
    color: COLORS.ink
  },
  bodyMuted: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '400' as const,
    color: COLORS.inkSecondary
  },
  title: {
    fontSize: 22,
    lineHeight: 27,
    letterSpacing: -0.3,
    fontWeight: '400' as const,
    color: COLORS.ink
  },
  display: {
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.6,
    fontWeight: '400' as const,
    color: COLORS.ink
  },
  mono: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: monoFont,
    color: COLORS.ink
  }
} as const;
