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
    /** Etiquetas muy pequeñas (estado de una cita, pestañas, línea de tiempo). */
    xxs: 11,
    xs: 12,
    sm: 14,
    md: 16,
    lg: 18,
    xl: 22,
    xxl: 28,
    hero: 34,
    /** Números grandes (cuenta regresiva del pago). */
    display: 40,
  },
  /**
   * Interlineado de cada tamaño (≈ 1,4 veces la letra). Nunca menor que el tamaño: así las líneas no se pisan
   * cuando el texto baja de línea con la letra grande del sistema.
   */
  lineHeight: {
    xxs: 16,
    xs: 18,
    sm: 20,
    md: 24,
    lg: 26,
    xl: 30,
    xxl: 36,
    hero: 42,
    display: 50,
  },
} as const;

/** Título de los encabezados de navegación (Stack y Tabs): Cormorant, centrado y del mismo tamaño en toda la app. */
export const headerTitleStyle = {
  fontFamily: typography.fontFamily.serifBold,
  fontSize: typography.size.xl,
} as const;

/** Opciones comunes de los encabezados de navegación. */
export const headerOptions = {
  headerStyle: { backgroundColor: colors.background },
  headerTintColor: colors.cacao,
  headerTitleStyle,
  headerTitleAlign: 'center',
  headerShadowVisible: false,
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

/** Tarjeta estándar: mismo fondo, borde, radio, relleno, margen y sombra en todas las pantallas. */
export const cardStyle = {
  backgroundColor: colors.pearl,
  borderRadius: radius.lg,
  borderWidth: 1,
  borderColor: colors.borderGoldSoft,
  padding: spacing.lg,
  marginBottom: spacing.md,
  ...shadow.soft,
} as const;

/** Título de tarjeta: centrado. */
export const cardTitleStyle = {
  fontFamily: typography.fontFamily.sansBold,
  fontSize: typography.size.md,
  lineHeight: typography.lineHeight.md,
  color: colors.cacao,
  textAlign: 'center',
} as const;

/** Texto centrado (bloque de arriba de cada pantalla: frase pequeña, título y descripción). */
export const centerText = { textAlign: 'center' } as const;

/** Mensaje de lista vacía: centrado. */
export const emptyTextStyle = {
  fontFamily: typography.fontFamily.sans,
  fontSize: typography.size.sm,
  lineHeight: typography.lineHeight.sm,
  color: colors.textMuted,
  textAlign: 'center',
} as const;

export const theme = {
  colors,
  spacing,
  radius,
  typography,
  shadow,
};

export type Theme = typeof theme;
