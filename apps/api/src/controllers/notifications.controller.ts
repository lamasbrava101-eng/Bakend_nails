import type { Request, Response, NextFunction } from 'express';
import { notificationsRepo } from '../repositories/notifications.repo.js';
import { AppError } from '../utils/errors.js';

/** Fase 4.7: avisos de la propia usuaria y sus push tokens. Todo filtrado por req.user.id. */
export const notificationsController = {
  async listUnseen(req: Request, res: Response, next: NextFunction) {
    try {
      res.status(200).json({ data: await notificationsRepo.listUnseen(req.user!.id) });
    } catch (e) {
      next(e);
    }
  },

  async markSeen(req: Request, res: Response, next: NextFunction) {
    try {
      const updated = await notificationsRepo.markSeen(req.user!.id, req.body.appointmentId, new Date());
      res.status(200).json({ data: { updated } });
    } catch (e) {
      next(e);
    }
  },

  async registerToken(req: Request, res: Response, next: NextFunction) {
    try {
      const row = await notificationsRepo.upsertToken(req.user!.id, req.body.token, req.body.platform);
      res.status(201).json({ data: { id: row.id, platform: row.platform, active: row.active } });
    } catch (e) {
      next(e);
    }
  },

  async removeToken(req: Request, res: Response, next: NextFunction) {
    try {
      if (!(await notificationsRepo.disableOwnToken(req.user!.id, req.body.token, new Date()))) {
        throw new AppError('NOT_FOUND', 404, 'Token no encontrado');
      }
      res.status(200).json({ data: { active: false } });
    } catch (e) {
      next(e);
    }
  },
};
