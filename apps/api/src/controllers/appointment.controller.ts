import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/errors.js';
import { appointmentService } from '../services/appointment.service.js';
import { studioConfigRepo } from '../repositories/studioConfig.repo.js';
import { getDesignStorage, getVoucherStorage } from '../storage/voucherStorage.js';
import { voucherEnv } from '../config/env.js';
import { APPOINTMENT_TOKEN_HEADER } from '../utils/appointmentToken.js';
import type { AppointmentViewer } from '../services/appointment.service.js';
import type { AppointmentRecord, AppointmentStatus, Role } from '../types/index.js';

function actorOf(req: Request): { id: string; role: Role } | null {
  return req.user?.id ? { id: req.user.id, role: req.user.role as Role } : null;
}

function viewerOf(req: Request): AppointmentViewer {
  const raw = req.header(APPOINTMENT_TOKEN_HEADER);
  const token = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
  // Mandó un Bearer que no sirve (vencido) y no trae token de reserva: 401 para que la app renueve la
  // sesión y reintente. Se responde antes de buscar la cita, así no revela si existe.
  if (!req.user && !token && req.headers.authorization?.startsWith('Bearer ')) {
    throw new AppError('UNAUTHORIZED', 401, 'Authentication required');
  }
  return { user: actorOf(req), token };
}

function isStaffRole(role: unknown): role is 'ADMIN' | 'MANICURIST' {
  return role === 'ADMIN' || role === 'MANICURIST';
}

/**
 * Ubicación exacta para la clienta: cita CONFIRMED/COMPLETED, o PENDING_PAYMENT con comprobante ya aceptado
 * por el OCR (el archivo solo se guarda si el OCR lo aceptó, así que basta `voucherUploadedAt`).
 * Nunca en CANCELLED (incluye comprobante rechazado por la manicurista) ni EXPIRED.
 */
function canRevealSalonLocation(appt: AppointmentRecord): boolean {
  if (appt.status === 'CONFIRMED' || appt.status === 'COMPLETED') return true;
  return appt.status === 'PENDING_PAYMENT' && Boolean(appt.voucherUploadedAt);
}

interface SalonLocation {
  exactAddress: string;
  arrivalReference: string;
  mapsUrl: string;
  lat: number | null;
  lng: number | null;
}

/** Ubicación privada del salón, leída de PostgreSQL una vez por petición. */
async function loadSalonLocation(): Promise<SalonLocation> {
  const { exactAddress, arrivalReference, mapsUrl, salonLat, salonLng } = await studioConfigRepo.get();
  return { exactAddress, arrivalReference, mapsUrl, lat: salonLat, lng: salonLng };
}

function withSalonLocation<T extends AppointmentRecord>(appt: T, loc: SalonLocation, opts?: { forceReveal?: boolean }) {
  const reveal = opts?.forceReveal || canRevealSalonLocation(appt);
  if (!reveal) return appt;
  const { exactAddress, arrivalReference, mapsUrl, lat, lng } = loc;
  return {
    ...appt,
    salonLocation: {
      exactAddress: exactAddress || '',
      arrivalReference: arrivalReference || '',
      mapsUrl: mapsUrl || '',
      // Coordenadas para "Cómo llegar": misma regla de revelado que la dirección. Solo si están
      // configuradas, así la forma de siempre (3 campos) no cambia para quien no las usa.
      ...(lat !== null && lng !== null ? { lat, lng } : {}),
    },
  };
}

/**
 * Forma pública de una cita (contrato /api/v1):
 *  - `voucherUrl`: URL firmada de corta duración (P5) o null. La ruta interna `voucherPath` nunca sale.
 *  - `salonLocation`: solo CONFIRMED/COMPLETED o staff.
 *  - `items[].designPhotos`: { id, url, createdAt } con URL firmada (fase 4.5); la ruta interna nunca sale.
 * Todas las respuestas de este controlador pasan por aquí; las listas se firman en un solo pedido.
 */
async function presentAll<T extends AppointmentRecord>(appts: T[], opts?: { forceReveal?: boolean }) {
  const paths = [...new Set(appts.map((a) => a.voucherPath).filter((p): p is string => Boolean(p)))];
  const designPaths = [...new Set(appts.flatMap((a) => a.items.flatMap((i) => i.designPhotos.map((p) => p.storagePath))))];
  const none = Promise.resolve(new Map<string, string | null>());
  const [loc, urls, designUrls] = await Promise.all([
    loadSalonLocation(),
    paths.length ? getVoucherStorage().signedUrls(paths, voucherEnv.signedUrlTtlSec) : none,
    designPaths.length ? getDesignStorage().signedUrls(designPaths, voucherEnv.signedUrlTtlSec) : none,
  ]);
  return appts.map((a) => {
    const { voucherPath, ...rest } = a;
    const voucherUrl = voucherPath ? urls.get(voucherPath) ?? null : null;
    const items = a.items.map((i) => ({
      ...i,
      designPhotos: i.designPhotos.map((p) => ({ id: p.id, url: designUrls.get(p.storagePath) ?? null, createdAt: p.createdAt })),
    }));
    return withSalonLocation({ ...rest, items, voucherUrl }, loc, opts);
  });
}

async function presentOne<T extends AppointmentRecord>(appt: T, opts?: { forceReveal?: boolean }) {
  return (await presentAll([appt], opts))[0];
}

export const appointmentController = {
  async availability(req: Request, res: Response, next: NextFunction) {
    try {
      const date = req.query.date;
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new AppError('VALIDATION_ERROR', 422, 'Invalid date');
      }
      /** Minutos positivos (máx. 24 h) o undefined si no viene; otro valor → 422. */
      const minutes = (name: string): number | undefined => {
        const raw = req.query[name];
        if (raw === undefined) return undefined;
        const n = Number(raw);
        if (typeof raw !== 'string' || !Number.isInteger(n) || n <= 0 || n > 24 * 60) {
          throw new AppError('VALIDATION_ERROR', 422, `Invalid ${name}`);
        }
        return n;
      };
      // Formato anterior: se valida igual que antes y se ignora (los turnos son fijos)
      if (req.query.durationMin !== undefined) {
        const n = Number(req.query.durationMin);
        if (!Number.isFinite(n) || n <= 0) throw new AppError('VALIDATION_ERROR', 422, 'Invalid durationMin');
      }
      const durationMaxMin = minutes('durationMaxMin');
      const durationMinMin = minutes('durationMinMin');
      if (durationMinMin !== undefined && durationMaxMin === undefined) {
        throw new AppError('VALIDATION_ERROR', 422, 'durationMaxMin is required');
      }
      const data = await appointmentService.availability(date, { durationMinMin, durationMaxMin });
      res.status(200).json({ data });
    } catch (e) {
      next(e);
    }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const { appointment, accessToken } = await appointmentService.create(req.body, actorOf(req));
      // accessToken (token de reserva) solo viaja en esta respuesta: la app lo guarda para ver/subir el comprobante
      res.status(201).json({ data: { ...(await presentOne(appointment)), accessToken } });
    } catch (e) {
      next(e);
    }
  },

  async staffList(req: Request, res: Response, next: NextFunction) {
    try {
      const status = typeof req.query.status === 'string' ? (req.query.status as AppointmentStatus) : undefined;
      const date = typeof req.query.date === 'string' ? req.query.date : undefined;
      const data = await appointmentService.listForStaff({ status, date });
      const forceReveal = isStaffRole(req.user?.role);
      res.status(200).json({ data: await presentAll(data, { forceReveal }) });
    } catch (e) {
      next(e);
    }
  },

  async get(req: Request, res: Response, next: NextFunction) {
    try {
      const appt = await appointmentService.get(req.params.id, viewerOf(req));
      const forceReveal = isStaffRole(req.user?.role);
      res.status(200).json({ data: await presentOne(appt, { forceReveal }) });
    } catch (e) {
      next(e);
    }
  },

  async voucher(req: Request, res: Response, next: NextFunction) {
    try {
      const appt = await appointmentService.uploadVoucher(req.params.id, req.body, viewerOf(req));
      res.status(200).json({ data: await presentOne(appt) });
    } catch (e) {
      next(e);
    }
  },

  async adminList(req: Request, res: Response, next: NextFunction) {
    try {
      const status = req.query.status as string | undefined;
      const from = req.query.from as string | undefined;
      const to = req.query.to as string | undefined;
      const data = await appointmentService.adminList({ status: status as AppointmentStatus | undefined, from, to });
      const forceReveal = isStaffRole(req.user?.role);
      res.status(200).json({ data: await presentAll(data, { forceReveal }) });
    } catch (e) {
      next(e);
    }
  },

  async approve(req: Request, res: Response, next: NextFunction) {
    try {
      const appt = await appointmentService.approve(req.params.id);
      res.status(200).json({ data: await presentOne(appt) });
    } catch (e) {
      next(e);
    }
  },

  async reject(req: Request, res: Response, next: NextFunction) {
    try {
      const appt = await appointmentService.reject(req.params.id);
      res.status(200).json({ data: await presentOne(appt) });
    } catch (e) {
      next(e);
    }
  },

  async complete(req: Request, res: Response, next: NextFunction) {
    try {
      const actor = isStaffRole(req.user?.role) && req.user?.id
        ? { userId: req.user.id, role: req.user.role as 'ADMIN' | 'MANICURIST' }
        : undefined;
      const appt = await appointmentService.complete(req.params.id, req.body ?? {}, actor);
      const forceReveal = isStaffRole(req.user?.role);
      res.status(200).json({ data: await presentOne(appt, { forceReveal }) });
    } catch (e) {
      next(e);
    }
  },

  async cancel(req: Request, res: Response, next: NextFunction) {
    try {
      const appt = await appointmentService.cancel(req.params.id, req.body?.reason);
      const forceReveal = isStaffRole(req.user?.role);
      res.status(200).json({ data: await presentOne(appt, { forceReveal }) });
    } catch (e) {
      next(e);
    }
  },

  async myList(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError('UNAUTHORIZED', 401, 'Authentication required');
      const data = await appointmentService.listForClient(userId);
      // Sanitiza salonLocation para clienta según estado (solo CONFIRMED/COMPLETED)
      res.status(200).json({ data: await presentAll(data) });
    } catch (e) {
      next(e);
    }
  },

  async myCancel(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError('UNAUTHORIZED', 401, 'Authentication required');
      const appt = await appointmentService.cancelForClient(userId, req.params.id, req.body?.reason);
      res.status(200).json({ data: await presentOne(appt) });
    } catch (e) {
      next(e);
    }
  },

  // ───────── Fase 4.5: diseño por servicio (solo la dueña con sesión) ─────────

  async addDesignPhoto(req: Request, res: Response, next: NextFunction) {
    try {
      const appt = await appointmentService.addDesignPhoto(req.params.id, req.params.itemId, res.locals.photo as Buffer, req.user!.id);
      res.status(201).json({ data: await presentOne(appt) });
    } catch (e) {
      next(e);
    }
  },

  async deleteDesignPhoto(req: Request, res: Response, next: NextFunction) {
    try {
      const appt = await appointmentService.deleteDesignPhoto(req.params.id, req.params.itemId, req.params.photoId, req.user!.id);
      res.status(200).json({ data: await presentOne(appt) });
    } catch (e) {
      next(e);
    }
  },

  async setDesignNote(req: Request, res: Response, next: NextFunction) {
    try {
      const appt = await appointmentService.setDesignNote(req.params.id, req.params.itemId, req.body.designNote, req.user!.id);
      res.status(200).json({ data: await presentOne(appt) });
    } catch (e) {
      next(e);
    }
  },

  async addLog(req: Request, res: Response, next: NextFunction) {
    try {
      const log = await appointmentService.addLog(req.params.id, req.body.note);
      res.status(201).json({ data: log });
    } catch (e) {
      next(e);
    }
  },

  async logs(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await appointmentService.logs(req.params.id);
      res.status(200).json({ data });
    } catch (e) {
      next(e);
    }
  },
};