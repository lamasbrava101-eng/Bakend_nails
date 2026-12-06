/**
 * Almacenamiento de comprobantes (P5).
 *
 * La BD guarda solo la RUTA (appointments.voucher_path). Quien tiene derecho a ver la cita recibe
 * una URL firmada de corta duración (voucherEnv.signedUrlTtlSec, 10–15 min); al volver a abrir la
 * pantalla la API firma de nuevo. El bucket es privado: sin firma no se puede descargar nada.
 *
 *  - SupabaseVoucherStorage: producción. Usa la clave service_role, que vive SOLO en el .env de la API.
 *  - LocalVoucherStorage: desarrollo y pruebas (memoria o carpeta). Su "URL firmada" es un data URI.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { designEnv, env, voucherEnv } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export interface VoucherStorage {
  readonly driver: 'supabase' | 'local';
  upload(objectPath: string, bytes: Buffer, contentType: string): Promise<void>;
  /** Firma varias rutas de una vez. Una ruta que no se pudo firmar queda en null. */
  signedUrls(objectPaths: string[], ttlSec: number): Promise<Map<string, string | null>>;
  /** Borra (mejor esfuerzo para compensaciones). Lanza si el proveedor responde error. */
  remove(objectPaths: string[]): Promise<void>;
}

function storageUnavailable(what = 'el comprobante'): AppError {
  // Sin datos de la clienta ni detalles del proveedor en la respuesta (RN-15)
  return new AppError('STORAGE_UNAVAILABLE', 503, `No se pudo guardar ${what}. Intenta de nuevo en unos minutos.`);
}

export class SupabaseVoucherStorage implements VoucherStorage {
  readonly driver = 'supabase' as const;
  private readonly client: SupabaseClient;

  constructor(
    url: string,
    serviceRoleKey: string,
    private readonly bucket: string,
    fetchImpl?: typeof fetch,
    /** Para mensajes de error: "el comprobante" o "la foto". */
    private readonly what = 'el comprobante',
  ) {
    this.client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
    });
  }

  async upload(objectPath: string, bytes: Buffer, contentType: string): Promise<void> {
    const { error } = await this.client.storage
      .from(this.bucket)
      .upload(objectPath, bytes, { contentType, upsert: false, cacheControl: '0' });
    if (error) {
      // eslint-disable-next-line no-console
      console.error(`[storage:${this.bucket}] fallo al subir:`, error.message);
      throw storageUnavailable(this.what);
    }
  }

  async signedUrls(objectPaths: string[], ttlSec: number): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>(objectPaths.map((p) => [p, null]));
    if (objectPaths.length === 0) return out;
    const { data, error } = await this.client.storage.from(this.bucket).createSignedUrls(objectPaths, ttlSec);
    if (error || !data) {
      // eslint-disable-next-line no-console
      console.error(`[storage:${this.bucket}] fallo al firmar URL:`, error?.message ?? 'sin datos');
      return out;
    }
    for (const item of data) {
      if (item.path && !item.error) out.set(item.path, item.signedUrl ?? item.signedURL ?? null);
    }
    return out;
  }

  async remove(objectPaths: string[]): Promise<void> {
    if (objectPaths.length === 0) return;
    const { error } = await this.client.storage.from(this.bucket).remove(objectPaths);
    if (error) throw new Error(`Storage remove failed: ${error.message}`);
  }
}

export class LocalVoucherStorage implements VoucherStorage {
  readonly driver = 'local' as const;
  private readonly memory = new Map<string, { bytes: Buffer; contentType: string }>();

  /** Sin `dir` guarda en memoria (pruebas); con `dir`, en disco (desarrollo). */
  constructor(private readonly dir: string | null = null) {}

  private file(objectPath: string): string {
    const base = path.resolve(this.dir as string);
    const full = path.resolve(base, objectPath);
    if (!full.startsWith(base + path.sep)) throw new Error('Ruta de comprobante inválida');
    return full;
  }

  async upload(objectPath: string, bytes: Buffer, contentType: string): Promise<void> {
    if (!this.dir) {
      if (this.memory.has(objectPath)) throw storageUnavailable();
      this.memory.set(objectPath, { bytes: Buffer.from(bytes), contentType });
      return;
    }
    const full = this.file(objectPath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, bytes, { flag: 'wx' }); // wx: nunca sobrescribe (como upsert: false)
    await fs.writeFile(`${full}.type`, contentType);
  }

  async signedUrls(objectPaths: string[]): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    for (const p of objectPaths) {
      const obj = await this.read(p);
      out.set(p, obj ? `data:${obj.contentType};base64,${obj.bytes.toString('base64')}` : null);
    }
    return out;
  }

  async remove(objectPaths: string[]): Promise<void> {
    for (const p of objectPaths) {
      if (!this.dir) {
        this.memory.delete(p);
        continue;
      }
      await fs.rm(this.file(p), { force: true });
      await fs.rm(`${this.file(p)}.type`, { force: true });
    }
  }

  /** Solo para pruebas y desarrollo. */
  async read(objectPath: string): Promise<{ bytes: Buffer; contentType: string } | null> {
    if (!this.dir) return this.memory.get(objectPath) ?? null;
    try {
      const full = this.file(objectPath);
      return { bytes: await fs.readFile(full), contentType: await fs.readFile(`${full}.type`, 'utf8') };
    } catch {
      return null;
    }
  }

  /** Solo para pruebas: rutas guardadas en memoria. */
  paths(): string[] {
    return [...this.memory.keys()];
  }
}

let instance: VoucherStorage | null = null;

export function createVoucherStorageFromEnv(): VoucherStorage {
  if (voucherEnv.driver === 'supabase') {
    if (!voucherEnv.supabaseUrl || !voucherEnv.supabaseServiceRoleKey) {
      throw new Error('VOUCHER_STORAGE=supabase requiere SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY');
    }
    return new SupabaseVoucherStorage(voucherEnv.supabaseUrl, voucherEnv.supabaseServiceRoleKey, voucherEnv.bucket);
  }
  if (env.nodeEnv === 'production') {
    // Un comprobante no puede quedar en el disco efímero de Render ni en memoria.
    throw new Error('En producción los comprobantes requieren Supabase Storage (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).');
  }
  return new LocalVoucherStorage(voucherEnv.localDir || null);
}

export function getVoucherStorage(): VoucherStorage {
  instance ??= createVoucherStorageFromEnv();
  return instance;
}

/** Solo para pruebas: reemplaza el almacenamiento (por ejemplo, uno que falla a propósito). */
export function setVoucherStorage(storage: VoucherStorage | null): void {
  instance = storage;
}

// ───────── Fotos del diseño por servicio (fase 4.5): bucket privado aparte, mismas reglas ─────────

let designInstance: VoucherStorage | null = null;

export function createDesignStorageFromEnv(): VoucherStorage {
  if (voucherEnv.driver === 'supabase') {
    if (!voucherEnv.supabaseUrl || !voucherEnv.supabaseServiceRoleKey) {
      throw new Error('VOUCHER_STORAGE=supabase requiere SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY');
    }
    return new SupabaseVoucherStorage(voucherEnv.supabaseUrl, voucherEnv.supabaseServiceRoleKey, designEnv.bucket, undefined, 'la foto');
  }
  if (env.nodeEnv === 'production') {
    throw new Error('En producción las fotos del diseño requieren Supabase Storage (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).');
  }
  return new LocalVoucherStorage(voucherEnv.localDir ? path.join(voucherEnv.localDir, 'designs') : null);
}

export function getDesignStorage(): VoucherStorage {
  designInstance ??= createDesignStorageFromEnv();
  return designInstance;
}

/** Solo para pruebas. */
export function setDesignStorage(storage: VoucherStorage | null): void {
  designInstance = storage;
}
