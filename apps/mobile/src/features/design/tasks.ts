/**
 * Tareas de subida del diseño de una cita recién creada (fase 4.5/4.6). Sin React ni React Native:
 * lógica pura, para poder revisarla aparte.
 *
 * Regla: cada servicio del carrito va a SU ítem de la cita (mismo serviceId). El límite de 3 fotos es
 * por servicio (3 en manos + 3 en pies = 6 por cita); nunca se suman fotos de servicios distintos.
 */

export type DesignPreferenceValue = 'AS_PHOTO' | 'WITH_CHANGES';

/** Una foto o la nota/opción pendiente de enviar; `label` dice qué es y de qué servicio (para el aviso de error). */
export type DesignTask =
  | { key: string; kind: 'photo'; itemId: string; uri: string; label: string }
  | { key: string; kind: 'note'; itemId: string; note: string; preference: DesignPreferenceValue | null; label: string };

export interface CartDesign {
  serviceId: string;
  serviceName: string;
  designPhotos: { key: string; uri: string }[];
  designNote: string;
  designPreference: DesignPreferenceValue | null;
}

export function designTasksFor(
  appt: { items?: { id?: string | null; serviceId: string }[] },
  cartItems: CartDesign[],
  maxPerItem = 3,
): DesignTask[] {
  const tasks: DesignTask[] = [];
  for (const c of cartItems) {
    const itemId = appt.items?.find((i) => i.serviceId === c.serviceId)?.id;
    if (!itemId) continue; // API anterior sin ids de ítem: no hay dónde subir
    // La opción solo cuenta si subió fotos (los chips solo se muestran con al menos una)
    const preference = c.designPhotos.length > 0 ? c.designPreference : null;
    const note = c.designNote.trim();
    if (note || preference) {
      tasks.push({ key: `${itemId}-note`, kind: 'note', itemId, note, preference, label: `Nota de ${c.serviceName}` });
    }
    // Tope por servicio (la pantalla ya no deja pasar de 3; esto evita un 422 seguro si algo se coló)
    c.designPhotos.slice(0, maxPerItem).forEach((p, i, list) => {
      tasks.push({
        key: `${itemId}-${p.key}`,
        kind: 'photo',
        itemId,
        uri: p.uri,
        label: list.length > 1 ? `Foto ${i + 1} de ${c.serviceName}` : `Foto de ${c.serviceName}`,
      });
    });
  }
  return tasks;
}
