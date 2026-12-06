import { Router } from 'express';
import { meController } from '../controllers/me.controller.js';
import { notificationsController } from '../controllers/notifications.controller.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import {
  notificationsSeenSchema,
  registerPushTokenSchema,
  removePushTokenSchema,
  updateMeSchema,
} from '../validators/me.validators.js';

const router = Router();

router.get('/', requireAuth, meController.get);
router.put('/', requireAuth, validate(updateMeSchema), meController.update);

// Fase 4.7: avisos de la cita (confirmada / comprobante rechazado) y push tokens de la clienta
router.get('/notifications', requireAuth, notificationsController.listUnseen);
router.post('/notifications/seen', requireAuth, validate(notificationsSeenSchema), notificationsController.markSeen);
router.post('/push-tokens', requireAuth, requireRole('CLIENT'), validate(registerPushTokenSchema), notificationsController.registerToken);
router.delete('/push-tokens', requireAuth, validate(removePushTokenSchema), notificationsController.removeToken);

export default router;
