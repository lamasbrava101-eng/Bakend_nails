import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';
import { reportService } from '../services/report.service.js';

const router = Router();

// P6: solo la Administradora (montos del estudio)
router.use(requireAuth, requireRole('ADMIN'));

router.get('/cash', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const str = (v: unknown) => (typeof v === 'string' ? v : v === undefined ? undefined : '');
    const data = await reportService.cash({ from: str(req.query.from), to: str(req.query.to) });
    res.status(200).json({ data });
  } catch (e) {
    next(e);
  }
});

export default router;
