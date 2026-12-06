/**
 * Recibe UNA foto por multipart/form-data (campo "photo") sin librerías nuevas: express.raw junta los bytes
 * (con tope) y el parser de FormData que trae Node (undici) separa las partes. Deja el archivo en
 * `res.locals.photo` (Buffer). La validación del tipo real (firma de bytes) la hace el servicio.
 */
import express, { type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../utils/errors.js';

/** Margen para los encabezados del multipart por encima del tamaño máximo del archivo. */
const MULTIPART_OVERHEAD = 64 * 1024;

export function singlePhotoUpload(maxBytes: number, field = 'photo') {
  const mb = Math.round(maxBytes / 1024 / 1024);
  const tooBig = () => new AppError('VALIDATION_ERROR', 422, `La foto supera el tamaño máximo (${mb} MB).`);
  const raw = express.raw({ type: 'multipart/form-data', limit: maxBytes + MULTIPART_OVERHEAD });

  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.is('multipart/form-data')) {
      next(new AppError('VALIDATION_ERROR', 422, `Envía la foto como multipart/form-data (campo "${field}").`));
      return;
    }
    raw(req, res, (err?: unknown) => {
      if (err) {
        const type = (err as { type?: string }).type;
        next(type === 'entity.too.large' ? tooBig() : new AppError('VALIDATION_ERROR', 422, 'No se pudo leer la foto.'));
        return;
      }
      void (async () => {
        const body = req.body as unknown;
        if (!Buffer.isBuffer(body)) throw new AppError('VALIDATION_ERROR', 422, 'No se pudo leer la foto.');
        let form: FormData;
        try {
          form = await new Response(new Uint8Array(body), { headers: { 'content-type': String(req.headers['content-type']) } }).formData();
        } catch {
          throw new AppError('VALIDATION_ERROR', 422, 'No se pudo leer la foto.');
        }
        const file = form.get(field);
        if (!file || typeof file === 'string') throw new AppError('VALIDATION_ERROR', 422, `Falta la foto (campo "${field}").`);
        if (file.size > maxBytes) throw tooBig();
        res.locals.photo = Buffer.from(await file.arrayBuffer());
        req.body = {};
      })().then(() => next(), next);
    });
  };
}
