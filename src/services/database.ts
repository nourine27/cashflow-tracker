import type {
  BudgetSettings,
  ClosedMonthSnapshot,
  SyncStatus,
  Transaction,
} from '../types';
import { getCredentials } from './auth';
import {
  DEFAULT_BUDGET_SETTINGS,
  MONTH_NAMES,
  calculateMonthBudget,
  formatMonthKey,
  isNewBudgetMonth,
} from '../utils/budget';

const CLOSED_MONTHS_KEY = 'cashflow_closed_months';
const CLOSED_SNAPSHOTS_KEY = 'cashflow_closed_snapshots';
const BUDGET_SETTINGS_KEY = 'cashflow_budget_settings';
const AUTO_ADVANCE_KEY = 'cashflow_auto_advance';
const LOCAL_CACHE_KEY = 'cashflow_data_cache';
const OFFLINE_QUEUE_KEY = 'cashflow_offline_queue';

export function convertToEUR(aed: number, rate = 4): number {
  const safeRate = rate > 0 ? rate : 4;
  return Math.round((aed / safeRate) * 100) / 100;
}
export function convertToDZD(aed: number, rate = 60): number {
  const safeRate = rate > 0 ? rate : 60;
  return Math.round(aed * safeRate * 100) / 100;
}
export function formatAED(amount: number): string {
  return `AED ${Math.abs(amount).toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function formatEUR(amount: number): string {
  return `€${Math.abs(amount).toLocaleString('en-EU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function formatDZD(amount: number): string {
  return `${Math.abs(amount).toLocaleString('en-DZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DZD`;
}

export interface QueueOp {
  action: 'add' | 'update' | 'delete';
  tx?: Transaction;
  id?: string;
  timestamp: number;
}

function normalize(data: Transaction[]): Transaction[] {
  return data
    .filter((t) => t && typeof t === 'object')
    .map((t) => ({
      ...t,
      date: t.date || '',
      description: t.description ?? '',
      amount: typeof t.amount === 'number' && Number.isFinite(t.amount) ? t.amount : Number(t.amount) || 0,
      type: t.type === 'Income' || Number(t.amount) > 0 ? 'Income' : 'Expense',
      paymentMethod: t.paymentMethod === 'Cash' ? 'Cash' : 'Card',
      _id: t._id || `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      incomeKind: t.incomeKind ?? null,
      budgetBucket: t.budgetBucket ?? null,
      allocationMonth: t.allocationMonth ?? null,
    }));
}

function getMonthSummary(data: Transaction[], month: string, year: number): { income: number; expenses: number; net: number } {
  const filled = data.filter((t) => t.month === month && t.year === year && t.description && t.amount !== 0);
  const income = filled.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const expenses = filled.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0);
  return { income, expenses, net: Math.round((income - expenses) * 100) / 100 };
}

function getNextMonth(currentMonth: string, currentYear: number): { month: string; year: number } {
  const idx = MONTH_NAMES.indexOf(currentMonth as (typeof MONTH_NAMES)[number]);
  if (idx === 11) return { month: 'January', year: currentYear + 1 };
  return { month: MONTH_NAMES[idx + 1], year: currentYear };
}

function getClosedMonths(): string[] {
  try {
    const s = localStorage.getItem(CLOSED_MONTHS_KEY);
    return s ? JSON.parse(s) : [];
  } catch {
    return [];
  }
}
function saveClosedMonths(m: string[]): void {
  try {
    localStorage.setItem(CLOSED_MONTHS_KEY, JSON.stringify(m));
  } catch {}
}

class DB {
  private ls: Set<(t: Transaction[]) => void> = new Set();
  private ss: Set<(s: SyncStatus) => void> = new Set();
  private data: Transaction[] = [];
  private queue: QueueOp[] = [];
  private onlineState = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  private isSyncing = false;
  private syncTimeout: ReturnType<typeof setTimeout> | null = null;
  private lastError: string | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.onlineState = true;
        this.notifyS({ syncing: false, lastSync: null, connected: true, error: null, queueLength: this.queue.length });
        this.processQueue();
      });
      window.addEventListener('offline', () => {
        this.onlineState = false;
        this.notifyS({ syncing: false, lastSync: null, connected: false, error: null, queueLength: this.queue.length });
      });
      window.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.processQueue();
      });
    }
  }

  async init(): Promise<void> {
    // 1. Load from local cache instantly
    try {
      const cached = localStorage.getItem(LOCAL_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) this.data = normalize(parsed);
      }
      const queued = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (queued) {
        const parsedQ = JSON.parse(queued);
        if (Array.isArray(parsedQ)) this.queue = parsedQ;
      }
    } catch (e) {
      console.error('Failed to load cache:', e);
    }

    this.notify();
    this.notifyS({ syncing: true, lastSync: null, connected: this.onlineState, error: null, queueLength: this.queue.length });

    // 2. Fetch from cloud
    await this.processQueue();
  }

  private persistLocal() {
    try {
      localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(this.data));
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(this.queue));
    } catch (e) {
      console.error('Failed to persist to localStorage', e);
    }
  }

  private enqueueOp(op: QueueOp) {
    this.queue.push(op);
    this.persistLocal();
    this.notifyS({ syncing: false, lastSync: null, connected: this.onlineState, error: this.lastError, queueLength: this.queue.length });
    this.processQueue();
  }

  private async processQueue() {
    if (!this.onlineState || this.isSyncing) return;
    this.isSyncing = true;
    this.notifyS({ syncing: true, lastSync: null, connected: true, error: null, queueLength: this.queue.length });

    try {
      const { password } = getCredentials();
      const res = await fetch('/api/data?t=' + Date.now(), {
        headers: { Authorization: 'Bearer ' + password },
      });
      if (res.status === 401) {
        import('./auth').then((auth) => {
          auth.logout(true);
          window.location.reload();
        });
        return;
      }
      if (!res.ok) {
        throw new Error(`API returned ${res.status}`);
      }
      const cloudData = await res.json();
      if (!Array.isArray(cloudData)) {
        throw new Error('Unexpected API response format');
      }

      // Apply our queue on top of cloud data
      let merged = normalize(cloudData);

      // Track deleted IDs in queue
      const deletedIds = new Set(this.queue.filter((q) => q.action === 'delete').map((q) => q.id));
      merged = merged.filter((t) => !deletedIds.has(t._id));

      // Upsert modified/added from queue
      for (const op of this.queue) {
        if ((op.action === 'add' || op.action === 'update') && op.tx) {
          const idx = merged.findIndex((x) => x._id === op.tx!._id);
          if (idx >= 0) merged[idx] = op.tx!;
          else merged.push(op.tx!);
        }
      }
      this.data = merged;
      this.persistLocal();
      this.notify();

      if (this.queue.length > 0) {
        const payload = { operations: this.queue };
        const postRes = await fetch('/api/data?t=' + Date.now(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + password,
          },
          body: JSON.stringify(payload),
        });
        if (postRes.status === 401) {
          import('./auth').then((auth) => {
            auth.logout(true);
            window.location.reload();
          });
          return;
        }
        if (postRes.ok) {
          this.queue = [];
          this.persistLocal();
        } else {
          throw new Error(`Failed to push queue (${postRes.status})`);
        }
      }

      this.lastError = null;
      this.notifyS({ syncing: false, lastSync: Date.now(), connected: true, error: null, queueLength: 0 });
    } catch (err) {
      this.lastError = `Sync error: ${err instanceof Error ? err.message : 'Unknown'}`;
      this.notifyS({ syncing: false, lastSync: null, connected: this.onlineState, error: this.lastError, queueLength: this.queue.length });
    } finally {
      this.isSyncing = false;
      if (this.queue.length > 0 && this.onlineState) {
        if (this.syncTimeout) clearTimeout(this.syncTimeout);
        this.syncTimeout = setTimeout(() => this.processQueue(), 10000);
      }
    }
  }

  getBudgetSettings(monthKey: string): BudgetSettings {
    try {
      const raw = localStorage.getItem(BUDGET_SETTINGS_KEY);
      if (raw) {
        const all = JSON.parse(raw) as Record<string, Partial<BudgetSettings>>;
        if (all && all[monthKey]) {
          return { ...DEFAULT_BUDGET_SETTINGS, ...all[monthKey] };
        }
      }
    } catch {}
    return { ...DEFAULT_BUDGET_SETTINGS };
  }

  saveBudgetSettings(monthKey: string, settings: BudgetSettings): void {
    try {
      const raw = localStorage.getItem(BUDGET_SETTINGS_KEY);
      const all = raw ? (JSON.parse(raw) as Record<string, BudgetSettings>) : {};
      all[monthKey] = { ...DEFAULT_BUDGET_SETTINGS, ...settings };
      localStorage.setItem(BUDGET_SETTINGS_KEY, JSON.stringify(all));
    } catch {}
  }

  getClosedSnapshot(monthKey: string): ClosedMonthSnapshot | null {
    try {
      const raw = localStorage.getItem(CLOSED_SNAPSHOTS_KEY);
      if (raw) {
        const all = JSON.parse(raw) as Record<string, ClosedMonthSnapshot>;
        return all[monthKey] || null;
      }
    } catch {}
    return null;
  }

  saveClosedSnapshot(snapshot: ClosedMonthSnapshot): void {
    try {
      const raw = localStorage.getItem(CLOSED_SNAPSHOTS_KEY);
      const all = raw ? (JSON.parse(raw) as Record<string, ClosedMonthSnapshot>) : {};
      all[snapshot.monthKey] = snapshot;
      localStorage.setItem(CLOSED_SNAPSHOTS_KEY, JSON.stringify(all));
    } catch {}
  }

  closeMonth(month: string, year: number): void {
    const closed = getClosedMonths();
    const key = `${month}-${year}`;
    if (!closed.includes(key)) {
      closed.push(key);
      saveClosedMonths(closed);
    }
    try {
      localStorage.removeItem(AUTO_ADVANCE_KEY);
    } catch {}
  }

  async closeAndAdvance(
    month: string,
    year: number
  ): Promise<{ month: string; year: number; amount: number; snapshot?: ClosedMonthSnapshot }> {
    this.closeMonth(month, year);
    const { month: nextMonth, year: nextYear } = getNextMonth(month, year);
    const nextMonthKey = formatMonthKey(nextYear, nextMonth);
    const monthKey = formatMonthKey(year, month);
    const closingDate = `${String(nextYear)}-${String(MONTH_NAMES.indexOf(nextMonth as (typeof MONTH_NAMES)[number]) + 1).padStart(2, '0')}-01`;

    let carryAmount = 0;
    let snapshot: ClosedMonthSnapshot | undefined;

    if (isNewBudgetMonth(year, month)) {
      const settings = this.getBudgetSettings(monthKey);
      const budget = calculateMonthBudget(this.data, year, month, settings);
      carryAmount = budget.closingCash;
      snapshot = {
        monthKey,
        month,
        year,
        earnedIncome: budget.earnedIncome,
        realExpenses: budget.realExpenses,
        monthlySaveGoal10: budget.monthlySaveGoal10,
        actualSavedThisMonth: budget.actualSavedThisMonth,
        goalMet: budget.goalMet,
        shortfallAed: budget.shortfallAed,
        closingCash: budget.closingCash,
        closedAt: new Date().toISOString(),
      };
      this.saveClosedSnapshot(snapshot);
    } else {
      carryAmount = getMonthSummary(this.data, month, year).net;
    }

    // Idempotent lookup: reuse existing auto-ob row for next month (never create duplicates)
    const deterministicId = `auto-ob-${nextMonthKey}`;
    const existing = this.data.find(
      (t) =>
        t._id === deterministicId ||
        (t.month === nextMonth && t.year === nextYear && t._id.startsWith('auto-ob-'))
    );

    const openingTx: Transaction = {
      _id: existing?._id || deterministicId,
      date: existing?.date || closingDate,
      description: 'OPENING BALANCE',
      amount: Math.round(carryAmount * 100) / 100,
      type: carryAmount >= 0 ? 'Income' : 'Expense',
      paymentMethod: existing?.paymentMethod || 'Card',
      month: nextMonth,
      year: nextYear,
      incomeKind: 'opening_balance',
      budgetBucket: 'transfer_internal',
      allocationMonth: nextMonthKey,
    };

    if (existing) {
      await this.updateTransaction(openingTx);
    } else {
      await this.addTransaction(openingTx);
    }

    return { month: nextMonth, year: nextYear, amount: carryAmount, snapshot };
  }

  getCurrentDisplayMonth(): { month: string; year: number } {
    try {
      const saved = localStorage.getItem('preferred_month');
      if (saved) {
        const parts = saved.split('-');
        if (parts.length === 2) return { month: parts[0], year: parseInt(parts[1], 10) };
      }
    } catch {}
    return { month: 'December', year: 2026 };
  }

  setDisplayMonth(month: string, year: number): void {
    try {
      localStorage.setItem('preferred_month', `${month}-${year}`);
    } catch {}
  }

  private notify(): void {
    this.ls.forEach((cb) => cb([...this.data]));
  }
  private notifyS(s: SyncStatus): void {
    this.ss.forEach((cb) => cb(s));
  }

  subscribe(cb: (t: Transaction[]) => void): () => void {
    this.ls.add(cb);
    cb([...this.data]);
    return () => this.ls.delete(cb);
  }

  onSyncStatusChange(cb: (s: SyncStatus) => void): () => void {
    this.ss.add(cb);
    cb({ syncing: this.isSyncing, lastSync: null, connected: this.onlineState, error: this.lastError, queueLength: this.queue.length });
    return () => this.ss.delete(cb);
  }

  getAllTransactions(): Transaction[] {
    return [...this.data];
  }
  isOnline(): boolean {
    return this.onlineState;
  }

  async addTransaction(tx: Transaction): Promise<void> {
    const t = normalize([tx])[0];
    this.data = [...this.data, t];
    this.persistLocal();
    this.notify();
    this.enqueueOp({ action: 'add', tx: t, timestamp: Date.now() });
  }

  async updateTransaction(tx: Transaction): Promise<void> {
    const t = normalize([tx])[0];
    const i = this.data.findIndex((x) => x._id === tx._id);
    if (i >= 0) {
      this.data = this.data.map((x, j) => (j === i ? t : x));
      this.persistLocal();
      this.notify();
      this.enqueueOp({ action: 'update', tx: t, timestamp: Date.now() });
    }
  }

  async deleteTransaction(id: string): Promise<void> {
    this.data = this.data.filter((x) => x._id !== id);
    this.persistLocal();
    this.notify();
    this.enqueueOp({ action: 'delete', id, timestamp: Date.now() });
  }

  exportData(): string {
    return JSON.stringify(this.data, null, 2);
  }

  async importData(json: string): Promise<boolean> {
    try {
      const p = JSON.parse(json);
      if (Array.isArray(p)) {
        const normalized = normalize(p);
        this.data = normalized;
        this.persistLocal();
        this.notify();
        this.queue = [];
        // Force sync full data
        const payload = JSON.stringify(this.data);
        const { password } = getCredentials();
        const res = await fetch('/api/data?t=' + Date.now(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + password,
          },
          body: payload,
        });
        if (res.ok) {
          this.persistLocal();
          return true;
        }
      }
    } catch {}
    return false;
  }
}

export const db = new DB();
