/**
 * Enlaces de Google Maps sin SDK ni claves de API: solo URLs públicas que abre el navegador o la app de Maps.
 * https://developers.google.com/maps/documentation/urls/get-started
 */

export interface Coords {
  lat: number;
  lng: number;
}

const fmt = (n: number) => String(Math.round(n * 1e6) / 1e6);

export function isValidCoords(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

/** Ruta desde donde esté la clienta hasta el local. */
export function directionsUrl({ lat, lng }: Coords): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${fmt(lat)},${fmt(lng)}`;
}

/** Ver el punto en el mapa (para que la administradora confirme). */
export function pointUrl({ lat, lng }: Coords): string {
  return `https://www.google.com/maps/search/?api=1&query=${fmt(lat)},${fmt(lng)}`;
}

/**
 * Lee coordenadas de un enlace largo de Google Maps:
 * ".../@-2.17,-79.92,17z", "?q=-2.17,-79.92", "query=", "destination=", "ll=" o "!3d-2.17!4d-79.92".
 * Los enlaces cortos (maps.app.goo.gl) no traen coordenadas: devuelve null y se guarda solo el enlace.
 */
export function coordsFromMapsLink(link: string): Coords | null {
  let text = link.trim();
  try {
    text = decodeURIComponent(text);
  } catch {
    // enlace con % sueltos: se analiza tal cual
  }
  const num = '(-?\\d{1,3}(?:\\.\\d+)?)';
  const patterns = [
    new RegExp(`!3d${num}!4d${num}`), // punto exacto del lugar (más preciso que el centro del mapa)
    new RegExp(`[?&](?:q|query|destination|ll|daddr)=${num}\\s*,\\s*${num}`),
    new RegExp(`@${num},${num}`),
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (isValidCoords(lat, lng)) return { lat, lng };
    }
  }
  return null;
}

export interface LocationLike {
  exactAddress?: string;
  mapsUrl?: string;
  lat?: number | null;
  lng?: number | null;
}

/** "Cómo llegar": coordenadas → ruta; si no, el enlace guardado; si tampoco hay, null (se muestra la dirección). */
export function bestDirectionsUrl(loc: LocationLike): string | null {
  if (isValidCoords(loc.lat, loc.lng)) return directionsUrl({ lat: loc.lat as number, lng: loc.lng as number });
  if (loc.mapsUrl && /^https?:\/\//i.test(loc.mapsUrl)) return loc.mapsUrl;
  return null;
}
