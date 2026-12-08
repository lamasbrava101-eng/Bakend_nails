/**
 * Finanzas (GET/POST/PATCH/DELETE /finance), solo ADMIN.
 *
 *  - Ingresos = Σ price_total de citas COMPLETED ("atendidas", el anticipo ya va incluido)
 *              + Σ clientas sin cita (WALK_IN). Una clienta sin cita NO es una cita: no ocupa turno.
 *  - Egresos  = Σ registros EXPENSE, con subtotal por categoría.
 *  - Balance  = Ingresos − Egresos.
 *  - Anticipos recibidos = Σ deposit_amount de citas CONFIRMED (aún no atendidas). No suman a ingresos.
 *
 * Rango: días del estudio (America/Guayaquil), con resolveRange de report.service (máx. 366 días).
 * Las citas cuentan por el día en que EMPIEZAN; los registros manuales, por su `entry_date`.
 * Montos con Prisma.Decimal; a number solo al final, redondeados a 2 decimales. Nunca lanza 500 por ids raros.
 */
import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../utils/errors.js';
import { localDayStartUtc, toStudyDate } from '../utils/time.js';
import { STUDIO_TIMEZONE, addDays, resolveRange } from './report.service.js';
import { financeRepo, toFinanceRecord, dateToDb, type FinanceEntryRecord } from '../repositories/finance.repo.js';
import {
  EXPENSE_CATEGORIES,
  type CreateFinanceEntryInput,
  type ExpenseCategory,
  type UpdateFinanceEntryInput,
} from '../validators/finance.validators.js';

export interface FinanceIncomeItem {
  /** APPOINTMENT = cita atendida (automática); WALK_IN = clienta sin cita (manual, editable). */
  source: 'APPOINTMENT' | 'WALK_IN';
  id: string;
  date: string;
  clientName: string | null;
  /** Servicios de la cita, o el servicio elegido para la clienta sin cita. */
  description: string | null;
  amount: number;
  /** Solo WALK_IN: el registro completo, para editarlo. */
  entry?: FinanceEntryRecord;
}

export interface FinanceSummary {
  from: string;
  to: string;
  timezone: string;
  currency: 'USD';
  income: {
    total: number;
    appointments: { total: number; count: number };
    walkIns: { total: number; count: number };
  };
  expenses: { total: number; count: number; byCategory: Record<ExpenseCategory, number> };
  balance: number;
  pendingDeposits: { total: number; count: number };
  incomeItems: FinanceIncomeItem[];
  expenseItems: FinanceEntryRecord[];
}

const notFound = () => new AppError('NOT_FOUND', 404, 'Registro no encontrado');
const money = (d: Prisma.Decimal) => d.toDecimalPlaces(2).toNumber();
const emptyToNull = (s: string | null | undefined) => (s == null || s.trim() === '' ? null : s.trim());

/** Valida el servicio (vigente) y devuelve los campos a guardar; null quita el servicio. */
async function serviceFields(serviceId: string | null | undefined) {
  if (serviceId === undefined) return {};
  if (serviceId === null) return { serviceId: null, serviceName: null };
  const svc = await financeRepo.findService(serviceId);
  if (!svc) throw new AppError('VALIDATION_ERROR', 422, 'El servicio no existe en el catálogo');
  return { serviceId: svc.id, serviceName: svc.name };
}

export const financeService = {
  async summary(query: { from?: string; to?: string }): Promise<FinanceSummary> {
    const range = resolveRange(query.from, query.to);
    const start = localDayStartUtc(range.from);
    const end = localDayStartUtc(addDays(range.to, 1)); // exclusivo
    const [appts, deposits, entries] = await Promise.all([
      financeRepo.completedAppointments(start, end),
      financeRepo.confirmedDeposits(start, end),
      financeRepo.listEntries(range.from, range.to),
    ]);

    const zero = new Prisma.Decimal(0);
    let apptTotal = zero;
    let walkInTotal = zero;
    let walkInCount = 0;
    let expenseTotal = zero;
    const byCategory = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c, zero])) as Record<ExpenseCategory, Prisma.Decimal>;

    const incomeItems: FinanceIncomeItem[] = appts.map((a) => {
      apptTotal = apptTotal.plus(a.priceTotal);
      const services = a.items.length > 0 ? a.items.map((i) => i.serviceName).join(', ') : a.serviceName;
      return {
        source: 'APPOINTMENT',
        id: a.id,
        date: toStudyDate(a.startAt),
        clientName: a.clientName,
        description: services,
        amount: money(a.priceTotal),
      };
    });

    const expenseItems: FinanceEntryRecord[] = [];
    for (const e of entries) {
      const record = toFinanceRecord(e);
      if (e.kind === 'WALK_IN') {
        walkInTotal = walkInTotal.plus(e.amount);
        walkInCount += 1;
        incomeItems.push({
          source: 'WALK_IN',
          id: e.id,
          date: record.date,
          clientName: record.clientName,
          description: record.serviceName,
          amount: money(e.amount),
          entry: record,
        });
      } else {
        expenseTotal = expenseTotal.plus(e.amount);
        const cat = (EXPENSE_CATEGORIES as readonly string[]).includes(e.category ?? '') ? (e.category as ExpenseCategory) : 'OTHER';
        byCategory[cat] = byCategory[cat].plus(e.amount);
        expenseItems.push(record);
      }
    }
    // Lista de ingresos por fecha (las citas ya vienen por hora; los manuales del mismo día van después)
    incomeItems.sort((a, b) => a.date.localeCompare(b.date));

    const incomeTotal = apptTotal.plus(walkInTotal);
    return {
      ...range,
      timezone: STUDIO_TIMEZONE,
      currency: 'USD',
      income: {
        total: money(incomeTotal),
        appointments: { total: money(apptTotal), count: appts.length },
        walkIns: { total: money(walkInTotal), count: walkInCount },
      },
      expenses: {
        total: money(expenseTotal),
        count: expenseItems.length,
        byCategory: Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c, money(byCategory[c])])) as Record<ExpenseCategory, number>,
      },
      balance: money(incomeTotal.minus(expenseTotal)),
      pendingDeposits: { total: money(deposits.sum ?? zero), count: deposits.count },
      incomeItems,
      expenseItems,
    };
  },

  async create(input: CreateFinanceEntryInput, userId: string | undefined): Promise<FinanceEntryRecord> {
    const common = {
      kind: input.kind,
      amount: new Prisma.Decimal(input.amount),
      entryDate: dateToDb(input.date),
      note: emptyToNull(input.note),
      createdById: userId ?? null,
    };
    const row =
      input.kind === 'WALK_IN'
        ? await financeRepo.create({
            ...common,
            category: null,
            clientName: emptyToNull(input.clientName),
            ...(await serviceFields(input.serviceId ?? null)),
          })
        : await financeRepo.create({
            ...common,
            category: input.category,
            itemName: input.itemName.trim(),
            quantity: input.quantity ?? null,
            storeName: emptyToNull(input.storeName),
          });
    return toFinanceRecord(row);
  },

  async update(id: string, patch: UpdateFinanceEntryInput): Promise<FinanceEntryRecord> {
    // `kind` no cambia nunca: leerlo antes para validar es seguro; el UPDATE vuelve a exigir que siga vigente
    const current = await financeRepo.findActive(id);
    if (!current) throw notFound();
    if (current.kind === 'WALK_IN' && patch.category !== undefined) {
      throw new AppError('VALIDATION_ERROR', 422, 'Una clienta sin cita no lleva categoría');
    }
    if (
      current.kind === 'WALK_IN' &&
      (patch.itemName !== undefined || patch.quantity !== undefined || patch.storeName !== undefined)
    ) {
      throw new AppError('VALIDATION_ERROR', 422, 'Una clienta sin cita no lleva qué se compró, cantidad ni lugar');
    }
    if (current.kind === 'EXPENSE' && (patch.clientName !== undefined || patch.serviceId !== undefined)) {
      throw new AppError('VALIDATION_ERROR', 422, 'Un egreso no lleva clienta ni servicio');
    }
    const data: Prisma.FinanceEntryUncheckedUpdateManyInput = {
      ...(patch.amount !== undefined ? { amount: new Prisma.Decimal(patch.amount) } : {}),
      ...(patch.date !== undefined ? { entryDate: dateToDb(patch.date) } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.clientName !== undefined ? { clientName: emptyToNull(patch.clientName) } : {}),
      ...(patch.itemName !== undefined ? { itemName: patch.itemName.trim() } : {}),
      ...(patch.quantity !== undefined ? { quantity: patch.quantity } : {}),
      ...(patch.storeName !== undefined ? { storeName: emptyToNull(patch.storeName) } : {}),
      ...(patch.note !== undefined ? { note: emptyToNull(patch.note) } : {}),
      ...(await serviceFields(patch.serviceId)),
    };
    const row = await financeRepo.updateActive(id, data);
    if (!row) throw notFound();
    return toFinanceRecord(row);
  },

  async remove(id: string): Promise<void> {
    if (!(await financeRepo.softDelete(id))) throw notFound();
  },
};
