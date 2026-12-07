import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { Canvas, Group, LinearGradient, Path, Skia, vec, type SkPath } from '@shopify/react-native-skia';
import { LUCIDE_PATHS, type IconName } from './lucidePaths';

export type { IconName };

/**
 * Tonos del ícono:
 * - gold: degradado dorado con un brillo sutil, como las letras del letrero (pestaña activa, acciones).
 * - soft: rosado dorado suave, sin brillo (pestaña inactiva).
 * - plain: un solo color (`color`), para íconos sobre fondos de color o en textos.
 */
export type IconTone = 'gold' | 'soft' | 'plain';

export const GOLD_GRADIENT = ['#F6E3A8', '#D4AF5E', '#A8792F', '#E9CB7E'];
const GOLD_POSITIONS = [0, 0.38, 0.72, 1];
export const SOFT_GRADIENT = ['#D7B4A3', '#B88F7C'];
const SHINE = 'rgba(255, 250, 230, 0.55)';

// Cada trazo se convierte una sola vez y se comparte entre todos los íconos iguales.
const cache = new Map<IconName, SkPath | null>();
function pathOf(name: IconName): SkPath | null {
  if (!cache.has(name)) cache.set(name, Skia.Path.MakeFromSVGString(LUCIDE_PATHS[name]));
  return cache.get(name) ?? null;
}

type Props = {
  name: IconName;
  size?: number;
  tone?: IconTone;
  /** Solo con tone="plain". */
  color?: string;
  /** Grosor del trazo sobre la cuadrícula de 24 (Lucide usa 2). */
  strokeWidth?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Ícono de línea (estilo Lucide) dibujado con React Native Skia.
 * Un Canvas por ícono: úsalo en pestañas, botones y encabezados, no en cada fila de una lista larga.
 */
export function GoldIcon({ name, size = 24, tone = 'gold', color = '#3E2723', strokeWidth = 2, style }: Props) {
  const path = pathOf(name);
  if (!path) return null;
  const scale = size / 24;

  return (
    <Canvas style={[{ width: size, height: size }, style]} pointerEvents="none">
      <Group transform={[{ scale }]}>
        <Path path={path} style="stroke" strokeWidth={strokeWidth} strokeCap="round" strokeJoin="round" color={color}>
          {tone === 'gold' && (
            <LinearGradient start={vec(2, 2)} end={vec(22, 22)} colors={GOLD_GRADIENT} positions={GOLD_POSITIONS} />
          )}
          {tone === 'soft' && <LinearGradient start={vec(0, 0)} end={vec(24, 24)} colors={SOFT_GRADIENT} />}
        </Path>
        {tone === 'gold' && (
          // Brillo: un filo claro y fino sobre el trazo, corrido hacia arriba a la izquierda, como el relieve del letrero.
          <Group transform={[{ translateX: -0.28 }, { translateY: -0.34 }]}>
            <Path
              path={path}
              style="stroke"
              strokeWidth={strokeWidth * 0.32}
              strokeCap="round"
              strokeJoin="round"
              color={SHINE}
            />
          </Group>
        )}
      </Group>
    </Canvas>
  );
}
