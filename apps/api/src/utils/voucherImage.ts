/**
 * Validación del archivo de comprobante (P5) ANTES del OCR y de subirlo a Storage.
 *
 *  - Solo se aceptan bytes de imagen (data URI base64 o base64 puro). Los enlaces http(s) se rechazan:
 *    si la API descargara URLs que manda el cliente, cualquiera podría hacerla pedir direcciones internas (SSRF).
 *  - El tipo se decide por los primeros bytes (firma del archivo), no por lo que declara el cliente:
 *    un "image/png" que en realidad es un PDF o un script se rechaza.
 *  - Tamaño máximo sobre los bytes ya decodificados (voucherEnv.maxBytes).
 */
import { AppError } from './errors.js';
import { voucherEnv } from '../config/env.js';

export type VoucherContentType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface VoucherImage {
  bytes: Buffer;
  contentType: VoucherContentType;
  ext: 'jpg' | 'png' | 'webp';
}

const BASE64_RE = /^[A-Za-z0-9+/_-]+={0,2}$/;

export function sniffImage(b: Buffer): Pick<VoucherImage, 'contentType' | 'ext'> | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { contentType: 'image/jpeg', ext: 'jpg' };
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { contentType: 'image/png', ext: 'png' };
  }
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    return { contentType: 'image/webp', ext: 'webp' };
  }
  return null;
}

export function parseVoucherImage(input: string, maxBytes = voucherEnv.maxBytes): VoucherImage {
  const raw = String(input ?? '').trim();
  if (/^https?:\/\//i.test(raw)) {
    throw new AppError('VALIDATION_ERROR', 422, 'Sube la imagen del comprobante; no se aceptan enlaces.');
  }
  let b64 = raw;
  const dataUri = /^data:([^;,]*)(;[^,]*)?,(.*)$/s.exec(raw);
  if (dataUri) {
    if (!/;base64/i.test(dataUri[2] ?? '')) {
      throw new AppError('VALIDATION_ERROR', 422, 'El comprobante debe enviarse como imagen en base64.');
    }
    b64 = dataUri[3];
  }
  b64 = b64.replace(/\s+/g, '');
  // Antes de decodificar: base64 ocupa ~4/3 del tamaño real (evita decodificar algo enorme)
  if (b64.length > Math.ceil((maxBytes * 4) / 3) + 4) {
    throw new AppError('VALIDATION_ERROR', 422, `El comprobante supera el tamaño máximo (${Math.round(maxBytes / 1024 / 1024)} MB).`);
  }
  if (!b64 || !BASE64_RE.test(b64)) {
    throw new AppError('VALIDATION_ERROR', 422, 'El comprobante debe ser una imagen (JPG, PNG o WebP).');
  }
  const bytes = Buffer.from(b64, b64.includes('-') || b64.includes('_') ? 'base64url' : 'base64');
  if (bytes.length > maxBytes) {
    throw new AppError('VALIDATION_ERROR', 422, `El comprobante supera el tamaño máximo (${Math.round(maxBytes / 1024 / 1024)} MB).`);
  }
  const kind = sniffImage(bytes);
  if (!kind) {
    throw new AppError('VALIDATION_ERROR', 422, 'El comprobante debe ser una imagen (JPG, PNG o WebP).');
  }
  return { bytes, ...kind };
}

/**
 * Foto del diseño (fase 4.5), ya recibida como bytes (multipart). Mismo criterio que el comprobante:
 * el tipo se decide por la firma del archivo (JPG/PNG/WebP), no por lo que declara el cliente. Sin OCR.
 */
export function parseDesignPhoto(bytes: Buffer, maxBytes: number): VoucherImage {
  if (bytes.length === 0) throw new AppError('VALIDATION_ERROR', 422, 'La foto está vacía.');
  if (bytes.length > maxBytes) {
    throw new AppError('VALIDATION_ERROR', 422, `La foto supera el tamaño máximo (${Math.round(maxBytes / 1024 / 1024)} MB).`);
  }
  const kind = sniffImage(bytes);
  if (!kind) throw new AppError('VALIDATION_ERROR', 422, 'La foto debe ser una imagen JPG, PNG o WebP.');
  return { bytes, ...kind };
}
