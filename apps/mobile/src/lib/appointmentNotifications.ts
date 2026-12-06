import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { DateTime } from 'luxon';
import { requireOptionalNativeModule } from 'expo';
import Constants, { ExecutionEnvironment } from 'expo-constants';
// Solo tipos: no carga el paquete. Cargarlo en Expo Go rompe la app ("Cannot find native module
// 'ExpoApplication'", desde su código de tokens push), por eso se carga bajo demanda con getNotifications().
import type * as NotificationsModule from 'expo-notifications';
import type { AppointmentRecord } from '@/features/booking/types';
import { env } from '@/config/env';

const STORAGE_KEY = 'nb_nails_appointment_reminders_v1';
const ANDROID_CHANNEL_ID = 'appointment-reminders';

type ReminderMap = Record<string, string>; // appointmentId -> notificationId

let handlerConfigured = false;
let permissionRequestedThisSession = false;
let permissionGrantedThisSession: boolean | null = null;

type NotificationsApi = typeof NotificationsModule;
let notificationsModule: NotificationsApi | null | undefined;

/** true dentro de Expo Go (cualquiera de las dos señales basta). */
export function isExpoGo(): boolean {
  return (
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    Constants.appOwnership === 'expo'
  );
}

/**
 * Carga segura de expo-notifications.
 *
 * Un try/catch NO basta: si `require` falla en tiempo de ejecución, Metro (en desarrollo) reporta el error
 * como fatal (pantalla roja) con ErrorUtils.reportFatalError y no lo relanza al catch. Por eso el `require`
 * solo se ejecuta cuando es seguro:
 *  1. Dentro de Expo Go → null, sin tocar el paquete (sin recordatorios locales; la app sigue funcionando).
 *  2. Si el módulo nativo 'ExpoApplication' no existe (lo exige el paquete al cargarse) → null.
 *     requireOptionalNativeModule devuelve null en vez de lanzar error.
 *  3. Solo entonces (APK / development build) se carga.
 */
export function getNotifications(): NotificationsApi | null {
  if (notificationsModule !== undefined) return notificationsModule;
  if (isExpoGo() || !requireOptionalNativeModule('ExpoApplication')) {
    notificationsModule = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    notificationsModule = require('expo-notifications') as NotificationsApi;
  } catch (e) {
    if (__DEV__) console.warn('[recordatorios] expo-notifications no disponible:', e instanceof Error ? e.message : e);
    notificationsModule = null;
  }
  return notificationsModule;
}

async function readMap(): Promise<ReminderMap> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ReminderMap) : {};
  } catch {
    return {};
  }
}

async function writeMap(map: ReminderMap): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors (must not break app flow)
  }
}

/** También lo usa el push de la fase 4.7: muestra el aviso aunque la app esté abierta. */
export async function ensureHandler(): Promise<void> {
  if (handlerConfigured) return;
  const Notifications = getNotifications();
  if (!Notifications) return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
    handlerConfigured = true;
  } catch {
    // ignore (Expo Go / unsupported env)
  }
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const Notifications = getNotifications();
  if (!Notifications) return;
  try {
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
      name: 'Recordatorios de citas',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  } catch {
    // ignore
  }
}

async function ensurePermission(): Promise<boolean> {
  if (permissionGrantedThisSession === true) return true;
  const Notifications = getNotifications();
  if (!Notifications) return false;
  try {
    await ensureAndroidChannel();
    const current = await Notifications.getPermissionsAsync();
    let granted = current.granted || current.ios?.status === Notifications.IosAuthorizationStatus?.PROVISIONAL;
    if (!granted && !permissionRequestedThisSession) {
      permissionRequestedThisSession = true;
      const req = await Notifications.requestPermissionsAsync();
      granted = req.granted || req.ios?.status === Notifications.IosAuthorizationStatus?.PROVISIONAL;
    }
    permissionGrantedThisSession = Boolean(granted);
    return Boolean(granted);
  } catch {
    permissionGrantedThisSession = false;
    return false;
  }
}

function formatShiftLocal(appt: AppointmentRecord): string {
  const start = DateTime.fromISO(appt.startAt, { zone: 'utc' }).setZone(env.studioTimeZone);
  const end = DateTime.fromISO(appt.endAt, { zone: 'utc' }).setZone(env.studioTimeZone);
  if (!start.isValid || !end.isValid) return '';
  return `${start.toFormat('HH:mm')} - ${end.toFormat('HH:mm')}`;
}

function reminderBody(appt: AppointmentRecord, audience: 'client' | 'staff'): string {
  const shift = formatShiftLocal(appt);
  const service = appt.serviceName || 'tu servicio';
  if (audience === 'staff') {
    return `Cita con ${appt.clientName || 'clienta'} en 1 hora${shift ? ` (${shift})` : ''} · ${service}.`;
  }
  return `Tu cita en Nb_nails es en 1 hora${shift ? ` (${shift})` : ''} · ${service}. ¡Te esperamos!`;
}

export async function cancelAppointmentReminder(appointmentId: string): Promise<void> {
  if (!appointmentId) return;
  try {
    const map = await readMap();
    const notifId = map[appointmentId];
    if (notifId) {
      try {
        await getNotifications()?.cancelScheduledNotificationAsync(notifId);
      } catch {
        // ignore if not found/unsupported
      }
      delete map[appointmentId];
      await writeMap(map);
    }
  } catch {
    // ignore
  }
}

export async function scheduleAppointmentReminder(
  appt: AppointmentRecord,
  audience: 'client' | 'staff' = 'client',
): Promise<void> {
  try {
    if (!appt?.id) return;
    if (appt.status !== 'CONFIRMED') {
      await cancelAppointmentReminder(appt.id);
      return;
    }

    const triggerDate = DateTime.fromISO(appt.startAt, { zone: 'utc' }).minus({ minutes: 60 }).toJSDate();
    if (!Number.isFinite(triggerDate.getTime()) || triggerDate.getTime() <= Date.now() + 30_000) {
      await cancelAppointmentReminder(appt.id);
      return;
    }

    const Notifications = getNotifications();
    if (!Notifications) return; // Expo Go: sin recordatorios locales

    await ensureHandler();
    const granted = await ensurePermission();
    if (!granted) return;

    const map = await readMap();
    const existingId = map[appt.id];
    if (existingId) {
      // Ya programada: no duplicar
      return;
    }

    const title = audience === 'staff' ? 'Recordatorio de cita (1 hora)' : 'Recordatorio de tu cita';
    const body = reminderBody(appt, audience);
    const identifier = await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: { appointmentId: appt.id, type: 'appointment_reminder_1h' },
        ...(Platform.OS === 'android' ? { channelId: ANDROID_CHANNEL_ID } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
      },
    });
    map[appt.id] = identifier;
    await writeMap(map);
  } catch {
    // No romper flujo si permisos/Expo Go no lo permiten
  }
}

export async function syncAppointmentReminders(
  appointments: AppointmentRecord[],
  audience: 'client' | 'staff',
): Promise<void> {
  try {
    if (!Array.isArray(appointments)) return;
    if (!getNotifications()) return; // Expo Go: nada que programar ni cancelar
    await ensureHandler();
    // Cancelar las que ya no deben tener recordatorio y programar CONFIRMED válidas
    for (const appt of appointments) {
      if (!appt?.id) continue;
      if (appt.status === 'CANCELLED' || appt.status === 'COMPLETED' || appt.status === 'EXPIRED') {
        await cancelAppointmentReminder(appt.id);
        continue;
      }
      if (appt.status === 'CONFIRMED') {
        await scheduleAppointmentReminder(appt, audience);
      } else {
        // PENDING_PAYMENT u otros: no programar
        await cancelAppointmentReminder(appt.id);
      }
    }
  } catch {
    // ignore
  }
}
