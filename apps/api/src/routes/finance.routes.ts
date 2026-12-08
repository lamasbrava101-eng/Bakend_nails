import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { financeService } from '../services/finance.service.js';
import { createFinanceEntrySchema, updateFinanceEntrySchema } from '../validators/finance.validators.js';

const router = Router();

// Finanzas: solo la Administradora (sin sesión 401, otros roles 403)
router.use(requireAuth, requireRole('ADMIN'));

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Un parámetro repetido llega como arreglo: se trata como inválido (422), igual que /reports/cash
    const str = (v: unknown) => (typeof v === 'string' ? v : v === undefined ? undefined : '');
    const data = await financeService.summary({ from: str(req.query.from), to: str(req.query.to) });
    res.status(200).json({ data });
  } catch (e) {
    next(e);
  }
});

router.post('/', validate(createFinanceEntrySchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ data: await financeService.create(req.body, req.user?.id) });
  } catch (e) {
    next(e);
  }
});

router.patch('/:id', validate(updateFinanceEntrySchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(200).json({ data: await financeService.update(req.params.id, req.body) });
  } catch (e) {
    next(e);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await financeService.remove(req.params.id);
    res.status(200).json({ data: null });
  } catch (e) {
    next(e);
  }
});

export default router;
