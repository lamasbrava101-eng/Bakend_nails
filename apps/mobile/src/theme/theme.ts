export const colors = {
  background: '#FAF5F0',
  cream: '#FAF5F0',
  nude: '#F2DFD8',
  pearl: '#FFFFFF',
  gold: '#C59B76',
  goldHover: '#B8895E',
  text: '#5D4742',
  cacao: '#3E2723',
  textMuted: 'rgba(93, 71, 66, 0.7)',
  textSoft: 'rgba(93, 71, 66, 0.6)',
  border: '#E6D2C1',
  borderGold: 'rgba(197, 155, 118, 0.4)',
  borderGoldSoft: 'rgba(197, 155, 118, 0.3)',
  danger: '#E57373',
  dangerDark: '#C62828',
  success: '#2E7D32',
  successBg: '#E8F5E9',
  warningBg: '#FFF8E1',
  warningText: '#8D6E63',
  overlay: 'rgba(0, 0, 0, 0.5)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  pill: 999,
} as const;

export const typography = {
  fontFamily: {
    serif: 'CormorantGaramond_600SemiBold',
    serifBold: 'CormorantGaramond_700Bold',
    sans: 'PlusJakartaSans_400Regular',
    sansMedium: 'PlusJakartaSans_500Medium',
    sansSemiBold: 'PlusJakartaSans_600SemiBold',
    sansBold: 'PlusJakartaSans_700Bold',
  },
  size: {
    xs: 12,
    sm: 14,
    md: 16,
    lg: 18,
    xl: 22,
    xxl: 28,
    hero: 34,
  },
} as const;

export const shadow = {
  soft: {
    shadowColor: '#5D4742',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
} as const;

export const theme = {
  colors,
  spacing,
  radius,
  typography,
  shadow,
};

export type Theme = typeof theme;
