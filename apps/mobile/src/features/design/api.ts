import { File } from 'expo-file-system';
import { ApiError, apiFetch, apiPatch, apiJson, translateApiMessage } from '@/api/client';
import type { AppointmentRecord } from '@/features/booking/types';

const itemPath = (appointmentId: string, itemId: string) =>
  `/appointments/${encodeURIComponent(appointmentId)}/items/${encodeURIComponent(itemId)}`;

/**
 * Sube UNA foto del diseño a un servicio de la cita (multipart, campo "photo").
 *
 * Expo SDK 58 usa `expo/fetch` como fetch global: su FormData solo acepta texto, Blob o un `File` de
 * expo-file-system. El objeto `{ uri, name, type }` de React Native clásico lo rechaza en el teléfono
 * ("Unsupported FormDataPart implementation") y la foto nunca llega a la API (bug de la fase 4.5).
 * Sin Content-Type a mano: fetch arma el boundary del multipart.
 */
export async function uploadDesignPhoto(appointmentId: string, itemId: string, uri: string): Promise<AppointmentRecord> {
  const file = new File(uri);
  if (!file.exists) {
    throw new ApiError('La foto ya no está en el teléfono. Quítala y vuelve a elegirla.', 0, 'FILE_MISSING');
  }
  const form = new FormData();
  form.append('photo', file as unknown as Blob);
  const res = await apiFetch(`${itemPath(appointmentId, itemId)}/design-photos`, { method: 'POST', body: form });
  if (!res.ok) {
    let message: string | undefined;
    let code: string | undefined;
    try {
      const json = (await res.json()) as { error?: { message?: string; code?: string } };
      message = json.error?.message;
      code = json.error?.code;
    } catch {
      // sin cuerpo JSON
    }
    throw new ApiError(translateApiMessage(message, res.status), res.status, code);
  }
  const json = (await res.json()) as { data: AppointmentRecord };
  return json.data;
}

export async function deleteDesignPhoto(appointmentId: string, itemId: string, photoId: string): Promise<AppointmentRecord> {
  return apiJson<AppointmentRecord>(`${itemPath(appointmentId, itemId)}/design-photos/${encodeURIComponent(photoId)}`, {
    method: 'DELETE',
  });
}

/** Nota para la manicurista (hasta 300 caracteres; vacía la borra) y, si se indica, la preferencia del diseño. */
export async function saveDesignNote(
  appointmentId: string,
  itemId: string,
  note: string,
  preference?: 'AS_PHOTO' | 'WITH_CHANGES' | null,
): Promise<AppointmentRecord> {
  return apiPatch<AppointmentRecord>(`${itemPath(appointmentId, itemId)}/design-note`, {
    designNote: note.trim() || null,
    ...(preference !== undefined ? { designPreference: preference } : {}),
  });
}
