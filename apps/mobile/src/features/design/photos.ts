import { Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/** Máximo de fotos del diseño por servicio (igual que la API). */
export const MAX_DESIGN_PHOTOS = 3;
/** Largo máximo de la nota para la manicurista (igual que la API). */
export const DESIGN_NOTE_MAX = 300;

const MAX_SIDE_PX = 1600;
const JPEG_QUALITY = 0.7;

/** Reduce la foto (lado mayor 1600 px) y la guarda como JPG calidad 0.7 antes de subirla. */
export async function compressDesignPhoto(uri: string, width?: number, height?: number): Promise<string> {
  const ctx = ImageManipulator.manipulate(uri);
  const w = width ?? 0;
  const h = height ?? 0;
  if (Math.max(w, h) > MAX_SIDE_PX) ctx.resize(w >= h ? { width: MAX_SIDE_PX } : { height: MAX_SIDE_PX });
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG });
  return saved.uri;
}

/**
 * Elige fotos de la galería (varias, hasta `remaining`) o toma una con la cámara, y las devuelve ya comprimidas.
 * [] si canceló o no dio permiso.
 */
export async function pickDesignPhotos(source: 'library' | 'camera', remaining: number): Promise<string[]> {
  if (remaining <= 0) return [];
  const perm =
    source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Permiso requerido', source === 'camera' ? 'Activa la cámara para tomar la foto de tu diseño.' : 'Activa el acceso a tus fotos para elegir tu diseño.');
    return [];
  }
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 1,
          allowsMultipleSelection: remaining > 1,
          selectionLimit: remaining,
        });
  if (result.canceled) return [];
  const assets = (result.assets ?? []).slice(0, remaining);
  const out: string[] = [];
  for (const a of assets) {
    try {
      out.push(await compressDesignPhoto(a.uri, a.width, a.height));
    } catch {
      Alert.alert('No se pudo preparar la foto', 'Prueba con otra imagen.');
    }
  }
  return out;
}
