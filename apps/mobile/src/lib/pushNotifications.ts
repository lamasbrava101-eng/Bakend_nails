/**
 * Fase 4.7: notificaciones push (cita confirmada / comprobante rechazado) con el servicio de Expo.
 *
 * Solo en APK / development build. En Expo Go `getNotifications()` devuelve null y todo esto no hace nada
 * (la clienta igual ve el aviso dentro de la app). Requisitos (ver docs de Expo SDK 58, push notifications setup):
 *  - `extra.eas.projectId` en app.json (lo agrega `eas init`); sin él no hay token y se omite el registro.
 *  - Android: credenciales FCM V1 subidas a EAS (`eas credentials`) para que Expo pueda entregar.
 *  - Android 13+: el canal debe existir antes de pedir permiso (por eso se crea primero).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { ensureHandler, getNotifications } from '@/lib/appointmentNotifications';
import { registerPushToken, removePushToken } from '@/features/notifications/api';

/** Mismo id que usa la API al enviar (ANDROID_CHANNEL_ID en clientNotification.service.ts). */
export const PUSH_CHANNEL_ID = 'appointment-updates';
const TOKEN_KEY = 'nb_nails_push_token_v1';

function projectId(): string | null {
  const fromExtra = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  return fromExtra ?? Constants.easConfig?.projectId ?? null;
}

/**
 * Pide permiso, obtiene el Expo push token y lo registra en la API. Devuelve el token o null
 * (Expo Go, sin permiso, sin projectId o sin red: la app sigue funcionando sin push).
 */
export async function registerForPushNotifications(): Promise<string | null> {
  const Notifications = getNotifications();
  if (!Notifications) return null;
  try {
    await ensureHandler();
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(PUSH_CHANNEL_ID, {
        name: 'Estado de tus citas',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    const current = await Notifications.getPermissionsAsync();
    let granted = current.granted;
    if (!granted && current.canAskAgain !== false) granted = (await Notifications.requestPermissionsAsync()).granted;
    if (!granted) return null;

    const id = projectId();
    if (!id) {
      if (__DEV__) console.warn('[push] falta extra.eas.projectId en app.json (ejecuta `eas init`); no se registra el token.');
      return null;
    }
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
    await registerPushToken(token, Platform.OS === 'ios' ? 'ios' : 'android');
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return token;
  } catch (e) {
    if (__DEV__) console.warn('[push] no se pudo registrar:', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Al cerrar sesión (con la sesión aún válida): el teléfono deja de recibir avisos de esta cuenta. */
export async function unregisterPushNotifications(): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return;
    await AsyncStorage.removeItem(TOKEN_KEY);
    await removePushToken(token);
  } catch {
    // Mejor esfuerzo: si falla, la API lo desactiva cuando Expo diga DeviceNotRegistered o al entrar otra cuenta
  }
}

/** id de la cita de una notificación tocada, o null. */
export function appointmentIdFromPush(data: unknown): string | null {
  const d = data as { type?: string; appointmentId?: unknown } | null | undefined;
  return d && d.type === 'appointment-review' && typeof d.appointmentId === 'string' ? d.appointmentId : null;
}
