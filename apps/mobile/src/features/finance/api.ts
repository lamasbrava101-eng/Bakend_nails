import { apiGet, apiJson, apiPatch, apiPost } from '@/api/client';

export type ExpenseCategory = 'PURCHASE' | 'INVESTMENT' | 'FIXED' | 'OTHER';
export type FinanceKind = 'WALK_IN' | 'EXPENSE';

export const EXPENSE_CATEGORIES: { key: ExpenseCategory; label: string; hint: string }[] = [
  { key: 'PURCHASE', label: 'Compras', hint: 'Materiales, esmaltes, acrílico, limas' },
  { key: 'INVESTMENT', label: 'Inversión', hint: 'Lámpara, torno, mueble, curso' },
  { key: 'FIXED', label: 'Gastos fijos', hint: 'Arriendo, luz, internet, transporte' },
  { key: 'OTHER', label: 'Otros', hint: 'Lo que no entra en las demás' },
];

export const CATEGORY_LABEL: Record<ExpenseCategory, string> = Object.fromEntries(
  EXPENSE_CATEGORIES.map((c) => [c.key, c.label]),
) as Record<ExpenseCategory, string>;

/** Registro manual: clienta sin cita (WALK_IN) o egreso (EXPENSE). */
export interface FinanceEntry {
  id: string;
  kind: FinanceKind;
  category: ExpenseCategory | null;
  amount: number;
  date: string; // YYYY-MM-DD (día del estudio)
  clientName: string | null;
  serviceId: string | null;
  serviceName: string | null;
  /** Solo egresos: qué se compró o en qué se invirtió. null en egresos guardados antes de este campo. */
  itemName: string | null;
  quantity: number | null;
  storeName: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceIncomeItem {
  source: 'APPOINTMENT' | 'WALK_IN';
  id: string;
  date: string;
  clientName: string | null;
  description: string | null;
  amount: number;
  entry?: FinanceEntry;
}

/** Respuesta de GET /finance (solo ADMIN). Montos en USD, ya redondeados a centavos. */
export interface FinanceSummary {
  from: string;
  to: string;
  timezone: string;
  currency: 'USD';
  income: { total: number; appointments: { total: number; count: number }; walkIns: { total: number; count: number } };
  expenses: { total: number; count: number; byCategory: Record<ExpenseCategory, number> };
  balance: number;
  pendingDeposits: { total: number; count: number };
  incomeItems: FinanceIncomeItem[];
  expenseItems: FinanceEntry[];
}

export type CreateFinancePayload =
  | { kind: 'WALK_IN'; amount: number; date: string; clientName?: string; serviceId?: string; note?: string }
  | {
      kind: 'EXPENSE';
      amount: number;
      date: string;
      category: ExpenseCategory;
      itemName: string;
      quantity?: number;
      storeName?: string;
      note?: string;
    };

export type UpdateFinancePayload = Partial<{
  amount: number;
  date: string;
  category: ExpenseCategory;
  clientName: string | null;
  serviceId: string | null;
  itemName: string;
  quantity: number | null;
  storeName: string | null;
  note: string | null;
}>;

export async function getFinance(from: string, to: string): Promise<FinanceSummary> {
  return apiGet<FinanceSummary>(`/finance?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
}

export async function createFinanceEntry(payload: CreateFinancePayload): Promise<FinanceEntry> {
  return apiPost<FinanceEntry>('/finance', payload);
}

export async function updateFinanceEntry(id: string, payload: UpdateFinancePayload): Promise<FinanceEntry> {
  return apiPatch<FinanceEntry>(`/finance/${encodeURIComponent(id)}`, payload);
}

export async function deleteFinanceEntry(id: string): Promise<void> {
  await apiJson<null>(`/finance/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
