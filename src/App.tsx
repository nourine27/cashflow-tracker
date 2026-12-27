import { Fragment, useState, useEffect, useMemo, useRef } from 'react';
import type {
  BudgetBucket,
  BudgetSettings,
  IncomeKind,
  NewTransaction,
  Transaction,
} from './types';
import { MONTHS } from './data/transactions';
import { db, convertToEUR, convertToDZD, formatAED, formatEUR, formatDZD } from './services/storage';
import {
  MONTH_NAMES,
  calculateMonthBudget,
  calculateSavingsAllocationCard,
  formatMonthKey,
  getEffectiveMonthKey,
  isNewBudgetMonth,
  resolveBudgetBucket,
  resolveIncomeKind,
  type AllocationKey,
} from './utils/budget';

const MONTH_ORDER = [...MONTH_NAMES];

const SAVINGS_CARD_ROWS: Array<{ key: AllocationKey; label: string; pct: number; subtitle: string }> = [
  {
    key: 'essentials',
    label: 'Basic Expenses',
    pct: 60,
    subtitle: 'Rent, groceries, pharmacy, baby, bills, transport, Tabby/Tamara',
  },
  {
    key: 'emergency',
    label: 'Emergency Fund',
    pct: 10,
    subtitle: 'Savings & reserve transfers',
  },
  {
    key: 'investment',
    label: 'Investment & Growth',
    pct: 20,
    subtitle: 'Courses, tools, software, assets',
  },
  {
    key: 'entertainment',
    label: 'Entertainment',
    pct: 10,
    subtitle: 'Dining out, delivery, mall, treats, barber',
  },
];

const INCOME_KIND_LABELS: Record<IncomeKind, string> = {
  earned_salary: 'Salary',
  side_income: 'Side Income',
  opening_balance: 'Opening Bal',
  refund: 'Refund',
  loan_advance: 'Loan/Adv',
};

const BUCKET_LABELS: Record<BudgetBucket, string> = {
  essentials: 'Essentials',
  emergency: 'Savings Goal',
  investment: 'Investment',
  entertainment: 'Entertainment',
  debt: 'Debt',
  transfer_internal: 'Internal',
};

const BUCKET_BADGE_CLASSES: Record<BudgetBucket, string> = {
  essentials: 'bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300',
  emergency: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300',
  investment: 'bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-300',
  entertainment: 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300',
  debt: 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300',
  transfer_internal: 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
};

const INCOME_BADGE_CLASSES: Record<IncomeKind, string> = {
  earned_salary: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300',
  side_income: 'bg-teal-100 text-teal-700 dark:bg-teal-900/50 dark:text-teal-300',
  opening_balance: 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
  refund: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/50 dark:text-cyan-300',
  loan_advance: 'bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-300',
};

function Toast({ message, type, onClose }: { message: string; type: 'success' | 'error'; onClose: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onClose, 3000);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div
      className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-6 py-3 rounded-xl shadow-lg flex items-center gap-2 animate-slide-down ${
        type === 'success' ? 'bg-green-500 text-white' : 'bg-red-500 text-white'
      }`}
    >
      {type === 'success' ? (
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
          <polyline points="22 4 12 14.01 9 11.01" />
        </svg>
      ) : (
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="10" />
          <line x1="15" y1="9" x2="9" y2="15" />
          <line x1="9" y1="9" x2="15" y2="15" />
        </svg>
      )}
      <span className="font-semibold">{message}</span>
    </div>
  );
}

function CurrencyConverter({ amount }: { amount: number }) {
  const [show, setShow] = useState(false);
  const eur = convertToEUR(amount);
  const dzd = convertToDZD(amount);

  return (
    <button type="button" onClick={() => setShow(!show)} className="text-xs text-slate-400 hover:text-blue-500 underline ml-1">
      {show ? 'Hide' : 'Convert'}
      {show && (
        <div className="absolute left-0 mt-1 bg-white dark:bg-slate-700 rounded-lg shadow-lg border border-slate-200 dark:border-slate-600 p-3 z-50 whitespace-nowrap text-left">
          <p className="text-[10px] text-slate-500 mb-1">EURO (÷ 4)</p>
          <p className="text-sm font-bold text-green-600 dark:text-green-400">{formatEUR(eur)}</p>
          <p className="text-[10px] text-slate-500 mt-2 mb-1">DINAR (× 60)</p>
          <p className="text-sm font-bold text-green-600 dark:text-green-400">{formatDZD(dzd)}</p>
        </div>
      )}
    </button>
  );
}

function RowMetaBadges({ tx, currentMonthKey }: { tx: Transaction; currentMonthKey: string }) {
  const isIncome = tx.type === 'Income' || tx.amount > 0;
  const effectiveKey = getEffectiveMonthKey(tx);
  const nativeKey = formatMonthKey(tx.year, tx.month);
  const isReallocated = Boolean(tx.allocationMonth && tx.allocationMonth !== nativeKey);

  if (isIncome) {
    const kind = resolveIncomeKind(tx);
    return (
      <span className="inline-flex items-center gap-1 ml-1.5 flex-wrap">
        {kind && (
          <span
            title={tx.incomeKind ? 'Manual income tag' : 'Auto-classified income tag'}
            className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${INCOME_BADGE_CLASSES[kind]}`}
          >
            {INCOME_KIND_LABELS[kind]}
          </span>
        )}
        {isReallocated && (
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
            → {effectiveKey === currentMonthKey ? effectiveKey : tx.allocationMonth}
          </span>
        )}
      </span>
    );
  }

  const bucket = resolveBudgetBucket(tx);
  return (
    <span className="inline-flex items-center gap-1 ml-1.5 flex-wrap">
      <span
        title={tx.budgetBucket ? 'Manual budget bucket' : 'Auto-classified budget bucket'}
        className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${BUCKET_BADGE_CLASSES[bucket]}`}
      >
        {BUCKET_LABELS[bucket]}
      </span>
      {isReallocated && (
        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
          → {tx.allocationMonth}
        </span>
      )}
    </span>
  );
}

function SavingsAllocationCard({ monthTransactions }: { monthTransactions: Transaction[] }) {
  const [expandedKey, setExpandedKey] = useState<AllocationKey | null>(null);

  const summary = useMemo(
    () => calculateSavingsAllocationCard(monthTransactions),
    [monthTransactions]
  );

  const dispatchedTotal =
    Math.round(
      (summary.dispatched.essentials +
        summary.dispatched.emergency +
        summary.dispatched.investment +
        summary.dispatched.entertainment) *
        100
    ) / 100;

  return (
    <div className="bg-gradient-to-r from-blue-50 to-purple-50 dark:from-blue-900/20 dark:to-purple-900/20 rounded-xl p-4 border border-blue-100 dark:border-blue-800">
      <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-3">Savings Allocation</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
              <th className="text-left py-2 font-semibold">Category</th>
              <th className="text-center py-2 font-semibold w-14">%</th>
              <th className="text-right py-2 font-semibold w-32">Dispatched (AED)</th>
              <th className="text-right py-2 font-semibold w-32">Real Spent (AED)</th>
            </tr>
          </thead>
          <tbody>
            {SAVINGS_CARD_ROWS.map((row) => {
              const items = summary.itemsByBucket[row.key];
              const isExpanded = expandedKey === row.key;
              return (
                <Fragment key={row.key}>
                  <tr
                    onClick={() => setExpandedKey(isExpanded ? null : row.key)}
                    className="border-b border-slate-100 dark:border-slate-700/50 cursor-pointer hover:bg-white/40 dark:hover:bg-slate-700/30 transition-colors"
                  >
                    <td className="py-2 pr-3">
                      <div className="text-slate-800 dark:text-slate-200 font-medium flex items-center gap-1.5">
                        <span className="text-[10px] text-slate-400 select-none">{isExpanded ? '▾' : '▸'}</span>
                        <span>{row.label}</span>
                        <span className="text-[10px] font-normal text-slate-400">
                          ({items.length} {items.length === 1 ? 'item' : 'items'})
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 pl-3.5">{row.subtitle}</div>
                    </td>
                    <td className="py-2 text-center text-slate-500 dark:text-slate-400">{row.pct}%</td>
                    <td className="py-2 text-right font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {summary.dispatched[row.key].toFixed(2)}
                    </td>
                    <td className="py-2 text-right font-mono font-semibold text-slate-700 dark:text-slate-200">
                      {summary.realSpent[row.key].toFixed(2)}
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr className="border-b border-slate-100 dark:border-slate-700/50 bg-white/50 dark:bg-slate-900/40">
                      <td colSpan={4} className="px-4 py-2">
                        {items.length === 0 ? (
                          <p className="text-[11px] text-slate-400 italic">No expenses mapped to this category this month.</p>
                        ) : (
                          <ul className="space-y-1 max-h-56 overflow-y-auto pr-1">
                            {items.map((item) => (
                              <li
                                key={item.tx._id}
                                className="flex items-center justify-between gap-3 text-[11px] text-slate-600 dark:text-slate-300"
                              >
                                <span className="truncate">
                                  <span className="font-mono text-slate-400">{item.tx.date}</span>
                                  {' — '}
                                  <span>{item.tx.description}</span>
                                  {item.isAutoFallback && (
                                    <span className="ml-1.5 text-[9px] font-mono text-amber-600 dark:text-amber-400">[auto]</span>
                                  )}
                                </span>
                                <span className="font-mono font-semibold shrink-0">{item.amountAbs.toFixed(2)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            <tr className="font-bold">
              <td className="py-2 text-slate-900 dark:text-white pl-3.5">Total</td>
              <td className="py-2 text-center text-slate-900 dark:text-white">100%</td>
              <td className="py-2 text-right font-mono text-slate-900 dark:text-white">{dispatchedTotal.toFixed(2)}</td>
              <td className="py-2 text-right font-mono text-slate-900 dark:text-white">{summary.realSpentTotal.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {summary.reconciliationDiff >= 0.01 && (
        <p className="text-[11px] text-red-500 mt-2">
          Warning: Real Spent ({summary.realSpentTotal.toFixed(2)}) differs from Total Expenses ({summary.totalExpenses.toFixed(2)}) by AED {summary.reconciliationDiff.toFixed(2)}
        </p>
      )}
      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
        {summary.footerText}
      </p>
    </div>
  );
}

function LegacyDashboard({ transactions, selectedMonth, year }: { transactions: Transaction[]; selectedMonth: string; year: number }) {
  const filled = transactions.filter((t) => t.description && t.amount !== 0);
  const monthData = filled.filter((t) => t.month === selectedMonth && t.year === year);
  const income = monthData.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const expenses = monthData.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0);
  const net = income - expenses;
  const savingsRate = income > 0 ? Math.round((net / income) * 100) : 0;

  return (
    <div className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 px-4 py-4">
      <div className="max-w-6xl mx-auto">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <div className="bg-green-50 dark:bg-green-900/30 rounded-xl p-3 border-l-4 border-l-green-500">
            <p className="text-[10px] font-medium text-green-600 dark:text-green-400 uppercase">Income</p>
            <p className="text-lg font-bold text-green-600 dark:text-green-400">{formatAED(income)}</p>
          </div>
          <div className="bg-red-50 dark:bg-red-900/30 rounded-xl p-3 border-l-4 border-l-red-500">
            <p className="text-[10px] font-medium text-red-600 dark:text-red-400 uppercase">Expenses</p>
            <p className="text-lg font-bold text-red-600 dark:text-red-400">{formatAED(expenses)}</p>
          </div>
          <div className="bg-blue-50 dark:bg-blue-900/30 rounded-xl p-3 border-l-4 border-l-blue-500">
            <p className="text-[10px] font-medium text-blue-600 dark:text-blue-400 uppercase">Savings Rate</p>
            <p className="text-lg font-bold text-blue-600 dark:text-blue-400">{savingsRate}%</p>
            <div className="w-full bg-slate-200 dark:bg-slate-600 rounded-full h-1.5 mt-1">
              <div className="bg-blue-500 h-1.5 rounded-full" style={{ width: `${Math.max(0, Math.min(100, savingsRate))}%` }} />
            </div>
          </div>
          <div className={`rounded-xl p-3 border-l-4 ${net >= 0 ? 'bg-slate-100 dark:bg-slate-700 border-l-slate-500' : 'bg-red-50 dark:bg-red-900/30 border-l-red-500'}`}>
            <p className="text-[10px] font-medium text-slate-500 uppercase">Net Balance</p>
            <p className={`text-lg font-bold ${net >= 0 ? 'text-slate-700 dark:text-slate-300' : 'text-red-500'}`}>
              {net < 0 ? '-' : ''}
              {formatAED(net)}
            </p>
          </div>
        </div>

        <SavingsAllocationCard monthTransactions={monthData} />
      </div>
    </div>
  );
}

function NewBudgetDashboard({
  transactions,
  selectedMonth,
  year,
  settings,
}: {
  transactions: Transaction[];
  selectedMonth: string;
  year: number;
  settings: BudgetSettings;
  onSettingsChange?: (next: BudgetSettings) => void;
}) {
  const budget = useMemo(
    () => calculateMonthBudget(transactions, year, selectedMonth, settings),
    [transactions, year, selectedMonth, settings]
  );

  const monthKey = formatMonthKey(year, selectedMonth);
  const monthRows = useMemo(
    () =>
      transactions.filter(
        (t) =>
          t.description &&
          t.description.trim().length > 0 &&
          t.amount !== 0 &&
          getEffectiveMonthKey(t) === monthKey
      ),
    [transactions, monthKey]
  );

  return (
    <div className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 px-4 py-4">
      <div className="max-w-6xl mx-auto space-y-4">
        {/* Top KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-green-50 dark:bg-green-900/30 rounded-xl p-3 border-l-4 border-l-green-500">
            <p className="text-[10px] font-medium text-green-600 dark:text-green-400 uppercase">Earned Income</p>
            <p className="text-lg font-bold text-green-600 dark:text-green-400">{formatAED(budget.earnedIncome)}</p>
            {budget.openingBalance > 0 && (
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                Opening: {formatAED(budget.openingBalance)} (excluded)
              </p>
            )}
          </div>
          <div className="bg-red-50 dark:bg-red-900/30 rounded-xl p-3 border-l-4 border-l-red-500">
            <p className="text-[10px] font-medium text-red-600 dark:text-red-400 uppercase">Real Expenses</p>
            <p className="text-lg font-bold text-red-600 dark:text-red-400">{formatAED(budget.realExpenses)}</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
              Essentials + Debt + Fun
            </p>
          </div>
          <div
            className={`rounded-xl p-3 border-l-4 ${
              budget.earnedIncome === 0
                ? 'bg-slate-100 dark:bg-slate-700 border-l-slate-400'
                : budget.goalMet
                ? 'bg-emerald-50 dark:bg-emerald-900/30 border-l-emerald-500'
                : 'bg-rose-50 dark:bg-rose-900/30 border-l-rose-500'
            }`}
          >
            <p className="text-[10px] font-medium text-slate-600 dark:text-slate-300 uppercase">10% End-of-Month Goal</p>
            {budget.earnedIncome === 0 ? (
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300 mt-1">Awaiting Income</p>
            ) : budget.goalMet ? (
              <div>
                <span className="inline-block text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white mt-0.5">
                  Goal Met ({formatAED(budget.actualSavedThisMonth)})
                </span>
              </div>
            ) : (
              <div>
                <span className="inline-block text-xs font-bold px-2 py-0.5 rounded-full bg-rose-500 text-white mt-0.5">
                  Short by {formatAED(budget.shortfallAed)}
                </span>
              </div>
            )}
            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
              Target 10%: {formatAED(budget.monthlySaveGoal10)}
            </p>
          </div>
          <div
            className={`rounded-xl p-3 border-l-4 ${
              budget.availableCash >= 0
                ? 'bg-slate-100 dark:bg-slate-700 border-l-cyan-500'
                : 'bg-red-50 dark:bg-red-900/30 border-l-red-500'
            }`}
          >
            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase">Available Cash</p>
            <p className={`text-lg font-bold ${budget.availableCash >= 0 ? 'text-slate-800 dark:text-slate-100' : 'text-red-500'}`}>
              {budget.availableCash < 0 ? '-' : ''}
              {formatAED(budget.availableCash)}
            </p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
              Free after bills: {budget.freeCashAfterBills < 0 ? '-' : ''}
              {formatAED(budget.freeCashAfterBills)}
            </p>
          </div>
        </div>

        <SavingsAllocationCard monthTransactions={monthRows} />
      </div>
    </div>
  );
}

function MobileDashboard({ transactions, selectedMonth, selectedYear }: { transactions: Transaction[]; selectedMonth: string; selectedYear: number }) {
  const filled = transactions.filter((t) => t.description && t.amount !== 0);
  const monthData = filled.filter((t) => t.month === selectedMonth && t.year === selectedYear);
  const income = monthData.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const expenses = monthData.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0);
  const net = income - expenses;
  const savingsRate = income > 0 ? Math.round((net / income) * 100) : 0;

  return (
    <div className="px-4 py-3 space-y-2 sm:hidden">
      <div className="flex gap-2">
        <div className="flex-1 bg-green-50 dark:bg-green-900/30 rounded-xl p-3 border-l-4 border-l-green-500">
          <p className="text-[10px] font-medium text-green-600 dark:text-green-400">Income</p>
          <p className="text-base font-bold text-green-600 dark:text-green-400">{formatAED(income)}</p>
        </div>
        <div className="flex-1 bg-red-50 dark:bg-red-900/30 rounded-xl p-3 border-l-4 border-l-red-500">
          <p className="text-[10px] font-medium text-red-600 dark:text-red-400">Expenses</p>
          <p className="text-base font-bold text-red-600 dark:text-red-400">{formatAED(expenses)}</p>
        </div>
      </div>
      <div className="flex gap-2">
        <div className="flex-1 bg-blue-50 dark:bg-blue-900/30 rounded-xl p-3 border-l-4 border-l-blue-500">
          <p className="text-[10px] font-medium text-blue-600 dark:text-blue-400">Savings {savingsRate}%</p>
          <div className="w-full bg-slate-200 dark:bg-slate-600 rounded-full h-1.5 mt-1">
            <div className="bg-blue-500 h-1.5 rounded-full" style={{ width: `${Math.max(0, Math.min(100, savingsRate))}%` }} />
          </div>
        </div>
        <div className={`flex-1 rounded-xl p-3 border-l-4 ${net >= 0 ? 'bg-slate-100 dark:bg-slate-700 border-l-slate-500' : 'bg-red-50 dark:bg-red-900/30 border-l-red-500'}`}>
          <p className="text-[10px] font-medium text-slate-500">Net</p>
          <p className={`text-base font-bold ${net >= 0 ? 'text-slate-700 dark:text-slate-300' : 'text-red-500'}`}>{formatAED(net)}</p>
        </div>
      </div>
    </div>
  );
}

function MobileTransactionCard({
  tx,
  currentMonthKey,
  showNewMeta,
  onEdit,
  onDelete,
  isEditing,
  form,
  onFormChange,
  onSave,
  onCancel,
}: {
  tx: Transaction;
  currentMonthKey: string;
  showNewMeta: boolean;
  onEdit: () => void;
  onDelete: () => void;
  isEditing: boolean;
  form: NewTransaction;
  onFormChange: (f: NewTransaction) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  if (isEditing) {
    return (
      <div className="bg-blue-50/70 dark:bg-blue-900/30 p-4 rounded-xl border border-blue-200 dark:border-blue-800 mb-2">
        <div className="space-y-3">
          <input
            type="date"
            value={form.date}
            onChange={(e) => onFormChange({ ...form, date: e.target.value })}
            className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2.5 font-mono bg-white dark:bg-slate-800 dark:text-white"
          />
          <input
            type="text"
            value={form.description}
            onChange={(e) => onFormChange({ ...form, description: e.target.value })}
            className="w-full text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2.5 bg-white dark:bg-slate-800 dark:text-white"
            placeholder="Description"
          />
          <div className="flex gap-2">
            <input
              type="number"
              step="0.01"
              value={form.amount || ''}
              onChange={(e) => onFormChange({ ...form, amount: parseFloat(e.target.value) || 0 })}
              className="flex-1 text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-3 py-2.5 font-mono bg-white dark:bg-slate-800 dark:text-white"
              placeholder="0.00"
            />
            <select
              value={form.type}
              onChange={(e) => onFormChange({ ...form, type: e.target.value as 'Income' | 'Expense' })}
              className="flex-1 text-sm border border-slate-200 dark:border-slate-600 rounded-lg px-2 py-2.5 bg-white dark:bg-slate-800 dark:text-white"
            >
              <option value="Expense">Expense</option>
              <option value="Income">Income</option>
            </select>
          </div>
          {showNewMeta && (
            <div className="flex gap-2">
              {form.type === 'Income' ? (
                <select
                  value={form.incomeKind || ''}
                  onChange={(e) => onFormChange({ ...form, incomeKind: (e.target.value || null) as IncomeKind | null })}
                  className="flex-1 text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2 py-2 bg-white dark:bg-slate-800 dark:text-white"
                >
                  <option value="">Income Kind (Auto)</option>
                  <option value="earned_salary">Earned Salary</option>
                  <option value="side_income">Side Income</option>
                  <option value="opening_balance">Opening Balance</option>
                  <option value="refund">Refund</option>
                  <option value="loan_advance">Loan / Advance</option>
                </select>
              ) : (
                <select
                  value={form.budgetBucket || ''}
                  onChange={(e) => onFormChange({ ...form, budgetBucket: (e.target.value || null) as BudgetBucket | null })}
                  className="flex-1 text-xs border border-slate-200 dark:border-slate-600 rounded-lg px-2 py-2 bg-white dark:bg-slate-800 dark:text-white"
                >
                  <option value="">Bucket (Auto)</option>
                  <option value="essentials">Essentials (60%)</option>
                  <option value="emergency">Savings Goal (10%)</option>
                  <option value="investment">Investment (20%)</option>
                  <option value="entertainment">Entertainment (10%)</option>
                  <option value="debt">Debt</option>
                  <option value="transfer_internal">Internal Transfer</option>
                </select>
              )}
              <input
                type="text"
                value={form.allocationMonth || ''}
                onChange={(e) => onFormChange({ ...form, allocationMonth: e.target.value || null })}
                placeholder="YYYY-MM"
                className="w-28 text-xs font-mono border border-slate-200 dark:border-slate-600 rounded-lg px-2 py-2 bg-white dark:bg-slate-800 dark:text-white"
              />
            </div>
          )}
          <div className="flex gap-2">
            <button onClick={onSave} className="flex-1 bg-green-500 text-white py-2.5 rounded-lg font-semibold text-sm">
              Save
            </button>
            <button onClick={onCancel} className="flex-1 bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-300 py-2.5 rounded-lg font-semibold text-sm">
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`group bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700 p-4 mb-2 ${
        tx.amount > 0 ? 'border-l-4 border-l-green-400' : 'border-l-4 border-l-red-400'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-[11px] font-mono text-slate-400">{tx.date}</span>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                tx.amount > 0
                  ? 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-400'
                  : 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-400'
              }`}
            >
              {tx.amount > 0 ? 'Income' : 'Expense'}
            </span>
          </div>
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            {tx.description}
            {showNewMeta && <RowMetaBadges tx={tx} currentMonthKey={currentMonthKey} />}
          </p>
          <div className="flex items-center gap-2 mt-1 relative">
            <span className={`text-sm font-bold font-mono ${tx.amount > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>
              {tx.amount > 0 ? '+' : '-'}
              {formatAED(tx.amount)}
            </span>
            <CurrencyConverter amount={Math.abs(tx.amount)} />
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                tx.paymentMethod === 'Card'
                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-400'
                  : 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-400'
              }`}
            >
              {tx.paymentMethod}
            </span>
          </div>
        </div>
        <div className="flex gap-1.5 shrink-0">
          <button onClick={onEdit} className="w-9 h-9 bg-blue-500 text-white rounded-lg font-semibold text-xs">
            Edit
          </button>
          <button onClick={onDelete} className="w-9 h-9 bg-red-500 text-white rounded-lg font-semibold text-xs">
            Del
          </button>
        </div>
      </div>
    </div>
  );
}

function DesktopTransactionRow({
  tx,
  currentMonthKey,
  showNewMeta,
  onEdit,
  onDelete,
  isEditing,
  form,
  onFormChange,
  onSave,
  onCancel,
}: {
  tx: Transaction;
  currentMonthKey: string;
  showNewMeta: boolean;
  onEdit: () => void;
  onDelete: () => void;
  isEditing: boolean;
  form: NewTransaction;
  onFormChange: (f: NewTransaction) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  if (isEditing) {
    return (
      <tr className="bg-blue-50/50 dark:bg-blue-900/20">
        <td className="px-3 py-2">
          <input
            type="date"
            value={form.date}
            onChange={(e) => onFormChange({ ...form, date: e.target.value })}
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 font-mono bg-white dark:bg-slate-800 dark:text-white"
          />
        </td>
        <td className="px-3 py-2 space-y-1.5">
          <input
            type="text"
            value={form.description}
            onChange={(e) => onFormChange({ ...form, description: e.target.value })}
            className="w-full text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 bg-white dark:bg-slate-800 dark:text-white"
          />
          {showNewMeta && (
            <div className="flex gap-1.5 flex-wrap">
              {form.type === 'Income' ? (
                <select
                  aria-label="Income Kind"
                  value={form.incomeKind || ''}
                  onChange={(e) => onFormChange({ ...form, incomeKind: (e.target.value || null) as IncomeKind | null })}
                  className="text-[11px] border border-slate-200 dark:border-slate-600 rounded px-1.5 py-1 bg-white dark:bg-slate-800 dark:text-white"
                >
                  <option value="">Income Kind (Auto)</option>
                  <option value="earned_salary">Earned Salary</option>
                  <option value="side_income">Side Income</option>
                  <option value="opening_balance">Opening Balance</option>
                  <option value="refund">Refund</option>
                  <option value="loan_advance">Loan / Advance</option>
                </select>
              ) : (
                <select
                  aria-label="Budget Bucket"
                  value={form.budgetBucket || ''}
                  onChange={(e) => onFormChange({ ...form, budgetBucket: (e.target.value || null) as BudgetBucket | null })}
                  className="text-[11px] border border-slate-200 dark:border-slate-600 rounded px-1.5 py-1 bg-white dark:bg-slate-800 dark:text-white"
                >
                  <option value="">Bucket (Auto)</option>
                  <option value="essentials">Essentials (60%)</option>
                  <option value="emergency">Savings Goal (10%)</option>
                  <option value="investment">Investment (20%)</option>
                  <option value="entertainment">Entertainment (10%)</option>
                  <option value="debt">Debt</option>
                  <option value="transfer_internal">Internal Transfer</option>
                </select>
              )}
              <input
                type="text"
                aria-label="Allocation Month"
                value={form.allocationMonth || ''}
                onChange={(e) => onFormChange({ ...form, allocationMonth: e.target.value || null })}
                placeholder="Alloc YYYY-MM"
                className="w-28 text-[11px] font-mono border border-slate-200 dark:border-slate-600 rounded px-1.5 py-1 bg-white dark:bg-slate-800 dark:text-white"
              />
            </div>
          )}
        </td>
        <td className="px-3 py-2">
          <input
            type="number"
            step="0.01"
            value={form.amount || ''}
            onChange={(e) => onFormChange({ ...form, amount: parseFloat(e.target.value) || 0 })}
            className="w-28 text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 font-mono bg-white dark:bg-slate-800 dark:text-white"
          />
        </td>
        <td className="px-3 py-2">
          <select
            value={form.type}
            onChange={(e) => onFormChange({ ...form, type: e.target.value as 'Income' | 'Expense' })}
            className="text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 bg-white dark:bg-slate-800 dark:text-white"
          >
            <option value="Income">Income</option>
            <option value="Expense">Expense</option>
          </select>
        </td>
        <td className="px-3 py-2">
          <select
            value={form.paymentMethod}
            onChange={(e) => onFormChange({ ...form, paymentMethod: e.target.value as 'Card' | 'Cash' })}
            className="text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 bg-white dark:bg-slate-800 dark:text-white"
          >
            <option value="Card">Card</option>
            <option value="Cash">Cash</option>
          </select>
        </td>
        <td className="px-3 py-2">
          <div className="flex gap-1">
            <button onClick={onSave} className="text-[10px] bg-green-500 text-white px-2.5 py-1.5 rounded font-semibold">
              Save
            </button>
            <button onClick={onCancel} className="text-[10px] bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-300 px-2.5 py-1.5 rounded font-semibold">
              Cancel
            </button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr
      className={`group border-b border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/50 ${
        tx.amount > 0 ? 'border-l-4 border-l-green-400' : 'border-l-4 border-l-red-400'
      }`}
    >
      <td className="px-3 py-2.5 text-xs font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">{tx.date}</td>
      <td className="px-3 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300">
        {tx.description}
        {showNewMeta && <RowMetaBadges tx={tx} currentMonthKey={currentMonthKey} />}
      </td>
      <td className="px-3 py-2.5">
        <span className={`text-sm font-bold font-mono ${tx.amount > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>
          {tx.amount > 0 ? '+' : '-'}
          {formatAED(tx.amount)}
        </span>
        <span className="relative inline-block ml-1">
          <CurrencyConverter amount={Math.abs(tx.amount)} />
        </span>
      </td>
      <td className="px-3 py-2.5">
        <span
          className={`text-[10px] font-semibold px-2 py-1 rounded-full ${
            tx.amount > 0
              ? 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-400'
              : 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-400'
          }`}
        >
          {tx.amount > 0 ? 'Income' : 'Expense'}
        </span>
      </td>
      <td className="px-3 py-2.5">
        <span
          className={`text-[10px] font-semibold px-2 py-1 rounded-full ${
            tx.paymentMethod === 'Card'
              ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-400'
              : 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-400'
          }`}
        >
          {tx.paymentMethod}
        </span>
      </td>
      <td className="px-3 py-2.5">
        <div className="flex gap-1">
          <button onClick={onEdit} className="text-[10px] bg-blue-500 hover:bg-blue-600 text-white px-2 py-1 rounded font-semibold">
            Edit
          </button>
          <button onClick={onDelete} className="text-[10px] bg-red-500 hover:bg-red-600 text-white px-2 py-1 rounded font-semibold">
            Del
          </button>
        </div>
      </td>
    </tr>
  );
}

export default function App({ onLogout }: { onLogout: () => void }) {
  const initialMonth = (() => {
    try {
      const saved = localStorage.getItem('preferred_month');
      if (saved) {
        const parts = saved.split('-');
        if (parts.length >= 2) {
          const parsedYear = parseInt(parts[parts.length - 1], 10);
          if (!Number.isNaN(parsedYear)) return { month: parts[0], year: parsedYear };
        }
      }
    } catch {}
    const now = new Date();
    return { month: MONTHS[now.getMonth()].name, year: now.getFullYear() };
  })();

  const [selectedMonth, setSelectedMonth] = useState(initialMonth.month);
  const [selectedYear, setSelectedYear] = useState(initialMonth.year);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<NewTransaction>({
    date: '',
    description: '',
    amount: 0,
    type: 'Expense',
    paymentMethod: 'Card',
    incomeKind: null,
    budgetBucket: null,
    allocationMonth: null,
  });
  const [addForm, setAddForm] = useState<NewTransaction>({
    date: '',
    description: '',
    amount: 0,
    type: 'Expense',
    paymentMethod: 'Card',
    incomeKind: null,
    budgetBucket: null,
    allocationMonth: null,
  });
  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('dark_mode');
      if (saved !== null) return saved === 'true';
      return true;
    }
    return true;
  });
  const [syncStatus, setSyncStatus] = useState<'cloud' | 'syncing' | 'offline'>('offline');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentMonthKey = formatMonthKey(selectedYear, selectedMonth);
  const isNewMode = isNewBudgetMonth(selectedYear, selectedMonth);

  const [budgetSettings, setBudgetSettings] = useState<BudgetSettings>(() =>
    db.getBudgetSettings(formatMonthKey(initialMonth.year, initialMonth.month))
  );

  useEffect(() => {
    setBudgetSettings(db.getBudgetSettings(currentMonthKey));
  }, [currentMonthKey]);

  const handleBudgetSettingsChange = (next: BudgetSettings) => {
    setBudgetSettings(next);
    db.saveBudgetSettings(currentMonthKey, next);
  };

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem('dark_mode', String(darkMode));
    } catch {}
  }, [darkMode]);

  useEffect(() => {
    db.init();
    const unsub = db.subscribe((txns) => {
      setAllTransactions(Array.isArray(txns) ? txns : []);
    });
    const unsubSync = db.onSyncStatusChange((status) => {
      setSyncStatus(status.syncing ? 'syncing' : status.connected ? 'cloud' : 'offline');
      setPendingCount(status.queueLength || 0);
      setSyncError(status.error || null);
    });
    return () => {
      unsub();
      unsubSync();
    };
  }, []);

  const filledTransactions = useMemo(
    () => allTransactions.filter((t) => t.description && t.description.trim().length > 0),
    [allTransactions]
  );

  const monthTransactions = useMemo(() => {
    return filledTransactions
      .filter((t) => {
        if (isNewMode) {
          return getEffectiveMonthKey(t) === currentMonthKey;
        }
        // Legacy months (< 2026-12): match month & year
        return t.month === selectedMonth && t.year === selectedYear;
      })
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [filledTransactions, isNewMode, currentMonthKey, selectedMonth, selectedYear]);

  const closePreview = useMemo(() => {
    if (!isNewMode) return null;
    return calculateMonthBudget(allTransactions, selectedYear, selectedMonth, budgetSettings);
  }, [isNewMode, allTransactions, selectedYear, selectedMonth, budgetSettings]);

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const defaultAddDate = useMemo(() => {
    const mNum = MONTH_ORDER.indexOf(selectedMonth as (typeof MONTH_ORDER)[number]) + 1;
    const prefix = `${selectedYear}-${String(mNum).padStart(2, '0')}`;
    if (todayStr.startsWith(prefix)) return todayStr;
    return `${prefix}-01`;
  }, [selectedMonth, selectedYear, todayStr]);

  const handleEdit = (tx: Transaction) => {
    setEditForm({
      date: tx.date,
      description: tx.description,
      amount: Math.abs(tx.amount),
      type: tx.amount > 0 ? 'Income' : 'Expense',
      paymentMethod: tx.paymentMethod,
      incomeKind: tx.incomeKind ?? null,
      budgetBucket: tx.budgetBucket ?? null,
      allocationMonth: tx.allocationMonth ?? null,
    });
    setEditingId(tx._id);
  };

  const handleEditSave = async () => {
    if (!editingId) return;
    const tx = monthTransactions.find((t) => t._id === editingId) || allTransactions.find((t) => t._id === editingId);
    if (!tx) return;
    const amount = editForm.type === 'Expense' ? -Math.abs(editForm.amount) : Math.abs(editForm.amount);
    const dateToUse = editForm.date || tx.date;
    const d = new Date(dateToUse + 'T00:00:00');
    const updated: Transaction = {
      ...tx,
      date: dateToUse,
      description: editForm.description,
      amount,
      type: editForm.type,
      paymentMethod: editForm.paymentMethod,
      month: MONTH_ORDER[d.getMonth()],
      year: d.getFullYear(),
      incomeKind: editForm.type === 'Income' ? editForm.incomeKind ?? null : null,
      budgetBucket: editForm.type === 'Expense' ? editForm.budgetBucket ?? null : null,
      allocationMonth: editForm.allocationMonth?.trim() || null,
    };
    await db.updateTransaction(updated);
    setEditingId(null);
    setEditForm({
      date: '',
      description: '',
      amount: 0,
      type: 'Expense',
      paymentMethod: 'Card',
      incomeKind: null,
      budgetBucket: null,
      allocationMonth: null,
    });
    setAllTransactions(db.getAllTransactions());
    setToast({ message: 'Transaction updated!', type: 'success' });
  };

  const handleDelete = async (id: string) => {
    await db.deleteTransaction(id);
    setAllTransactions(db.getAllTransactions());
    setToast({ message: 'Transaction deleted!', type: 'success' });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addForm.description.trim()) return;
    const amount = addForm.type === 'Expense' ? -Math.abs(addForm.amount) : Math.abs(addForm.amount);
    const dateToUse = addForm.date || defaultAddDate;
    const d = new Date(dateToUse + 'T00:00:00');
    const id = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newTx: Transaction = {
      _id: id,
      date: dateToUse,
      description: addForm.description,
      amount,
      type: addForm.type,
      paymentMethod: addForm.paymentMethod,
      month: MONTH_ORDER[d.getMonth()],
      year: d.getFullYear(),
      incomeKind: addForm.type === 'Income' ? addForm.incomeKind ?? null : null,
      budgetBucket: addForm.type === 'Expense' ? addForm.budgetBucket ?? null : null,
      allocationMonth: addForm.allocationMonth?.trim() || null,
    };
    await db.addTransaction(newTx);
    setAddForm({
      date: '',
      description: '',
      amount: 0,
      type: 'Expense',
      paymentMethod: 'Card',
      incomeKind: null,
      budgetBucket: null,
      allocationMonth: null,
    });
    setShowAdd(false);
    setToast({ message: '✅ Saved', type: 'success' });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const ok = await db.importData(text);
      if (ok) {
        setAllTransactions(db.getAllTransactions());
        setToast({ message: 'Backup imported!', type: 'success' });
      } else {
        setToast({ message: 'Import failed (check JSON format)', type: 'error' });
      }
    } catch {
      setToast({ message: 'Failed to read import file', type: 'error' });
    } finally {
      e.target.value = '';
    }
  };

  const selectMonthYear = (m: string, y: number) => {
    setSelectedMonth(m);
    setSelectedYear(y);
    setEditingId(null);
    try {
      localStorage.setItem('preferred_month', `${m}-${y}`);
    } catch {}
  };

  const nextMonthName = selectedMonth === 'December' ? 'January' : MONTH_ORDER[MONTH_ORDER.indexOf(selectedMonth as (typeof MONTH_ORDER)[number]) + 1];
  const nextYearNum = selectedMonth === 'December' ? selectedYear + 1 : selectedYear;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex flex-col">
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

      <input ref={fileInputRef} type="file" accept="application/json,.json" onChange={handleImportFile} className="hidden" />

      {/* Mobile Header */}
      <header className="sm:hidden bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 px-4 pt-4 pb-3 sticky top-0 z-40">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="32" height="32">
              <defs>
                <linearGradient id="hm" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#8B5CF6" />
                  <stop offset="100%" stopColor="#06B6D4" />
                </linearGradient>
              </defs>
              <rect width="512" height="512" rx="110" fill="url(#hm)" />
              <text x="256" y="335" fontFamily="system-ui,-apple-system,sans-serif" fontSize="280" fontWeight="800" fill="white" textAnchor="middle">
                $
              </text>
            </svg>
            <div>
              <h1 className="text-base font-bold text-slate-900 dark:text-white">My Cashflow</h1>
              <p className="text-[10px] text-slate-500">
                {selectedMonth} {selectedYear} · {monthTransactions.length} txns
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => setDarkMode(!darkMode)} className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-yellow-500 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700">
              {darkMode ? (
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                </svg>
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
            <button onClick={onLogout} className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-red-500 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </button>
            <button onClick={() => setShowAdd(true)} className="w-10 h-10 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-full flex items-center justify-center shadow-lg shrink-0">
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {/* Desktop Header */}
      <header className="hidden sm:block bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 px-4 sm:px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="36" height="36">
              <defs>
                <linearGradient id="hg" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#8B5CF6" />
                  <stop offset="100%" stopColor="#06B6D4" />
                </linearGradient>
              </defs>
              <rect width="512" height="512" rx="110" fill="url(#hg)" />
              <text x="256" y="335" fontFamily="system-ui,-apple-system,sans-serif" fontSize="280" fontWeight="800" fill="white" textAnchor="middle">
                $
              </text>
            </svg>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">My Cashflow</h1>
              <p className="text-[10px] text-slate-500">{monthTransactions.length} transactions</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div
              className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-semibold ${
                syncStatus === 'cloud'
                  ? 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-400'
                  : syncStatus === 'offline'
                  ? 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-400'
                  : 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-400'
              }`}
            >
              {syncStatus === 'syncing' ? (
                <svg className="animate-spin" xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                </svg>
              ) : syncStatus === 'cloud' ? (
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
                </svg>
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="1" y1="1" x2="23" y2="23" />
                  <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" />
                  <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" />
                </svg>
              )}
              {syncStatus === 'syncing' ? 'Syncing...' : syncStatus === 'cloud' ? 'Synced' : 'Offline'}
              {pendingCount > 0 ? ` (${pendingCount} pending)` : ''}
            </div>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-blue-500 px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              Import
            </button>
            <button
              onClick={() => {
                const data = db.exportData();
                const blob = new Blob([data], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `cashflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-blue-500 px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              Export
            </button>
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-yellow-500 px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              {darkMode ? (
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                </svg>
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
              {darkMode ? 'Light' : 'Dark'}
            </button>
            <div className="text-xs text-slate-500">
              {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </div>
            <button
              onClick={onLogout}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-red-500 px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              Logout
            </button>
          </div>
        </div>
      </header>

      {/* Inline Sync Error Banner */}
      {syncError && (
        <div className="bg-red-500/10 border-b border-red-500/30 px-4 py-2 text-center text-xs font-medium text-red-600 dark:text-red-300">
          {syncError} — Showing locally cached data.
        </div>
      )}

      {/* Month & Year Selector */}
      <div className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 px-3 sm:px-6 py-2">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-hide">
            {/* Year Switcher */}
            <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 mr-2 shrink-0 overflow-hidden">
              <button
                type="button"
                aria-label="Previous year"
                onClick={() => selectMonthYear(selectedMonth, selectedYear - 1)}
                className="px-2 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                ‹
              </button>
              <span className="px-2 py-1.5 text-xs font-bold font-mono text-slate-800 dark:text-white">{selectedYear}</span>
              <button
                type="button"
                aria-label="Next year"
                onClick={() => selectMonthYear(selectedMonth, selectedYear + 1)}
                className="px-2 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                ›
              </button>
            </div>

            {MONTHS.map((m) => (
              <button
                key={m.name}
                onClick={() => selectMonthYear(m.name, selectedYear)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                  selectedMonth === m.name
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {m.name.slice(0, 3)}
              </button>
            ))}

            <button
              onClick={() => setShowCloseModal(true)}
              className="px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 border border-amber-500/20 ml-2"
            >
              Close Month
            </button>

            <span
              className={`ml-auto px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap shrink-0 ${
                isNewMode
                  ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30'
                  : 'bg-slate-200/80 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
              }`}
            >
              {isNewMode ? 'Dec 2026+ (60/10/20/10)' : '≤ Nov 2026 (Legacy)'}
            </span>
          </div>
        </div>
      </div>

      {/* Dashboard */}
      {isNewMode ? (
        <NewBudgetDashboard
          transactions={allTransactions}
          selectedMonth={selectedMonth}
          year={selectedYear}
          settings={budgetSettings}
          onSettingsChange={handleBudgetSettingsChange}
        />
      ) : (
        <LegacyDashboard transactions={allTransactions} selectedMonth={selectedMonth} year={selectedYear} />
      )}

      {/* Desktop Content */}
      <main className="hidden sm:flex flex-col flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 py-4 space-y-4">
        <div className="flex justify-end">
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="flex items-center gap-1.5 bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 rounded-md text-sm font-semibold shadow-sm"
          >
            <span>+</span> Add Transaction
          </button>
        </div>

        {showAdd && (
          <form
            onSubmit={handleAdd}
            className="border-2 border-dashed border-blue-400 dark:border-blue-500 rounded-xl p-5 bg-blue-50/40 dark:bg-blue-900/20"
          >
            <div className="flex flex-col sm:flex-row gap-3 items-end">
              <div className="w-full sm:w-36">
                <label className="text-[10px] font-medium text-slate-600 dark:text-slate-400 uppercase block mb-1">Date</label>
                <input
                  type="date"
                  value={addForm.date || defaultAddDate}
                  onChange={(e) => setAddForm((f) => ({ ...f, date: e.target.value }))}
                  className="w-full h-10 border border-slate-200 dark:border-slate-600 rounded-md px-3 text-sm font-mono bg-white dark:bg-slate-700 dark:text-white"
                />
              </div>
              <div className="flex-1 w-full">
                <label className="text-[10px] font-medium text-slate-600 dark:text-slate-400 uppercase block mb-1">Description</label>
                <input
                  type="text"
                  value={addForm.description}
                  onChange={(e) => setAddForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="e.g. Carrefour, Salary..."
                  className="w-full h-10 border border-slate-200 dark:border-slate-600 rounded-md px-3 text-sm bg-white dark:bg-slate-700 dark:text-white"
                  required
                />
              </div>
              <div className="w-full sm:w-36">
                <label className="text-[10px] font-medium text-slate-600 dark:text-slate-400 uppercase block mb-1">Amount (AED)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={addForm.amount || ''}
                  onChange={(e) => setAddForm((f) => ({ ...f, amount: parseFloat(e.target.value) || 0 }))}
                  placeholder="0.00"
                  className="w-full h-10 border border-slate-200 dark:border-slate-600 rounded-md px-3 text-sm font-mono bg-white dark:bg-slate-700 dark:text-white"
                  required
                />
              </div>
              <div className="w-full sm:w-36">
                <label className="text-[10px] font-medium text-slate-600 dark:text-slate-400 uppercase block mb-1">Type</label>
                <select
                  value={addForm.type}
                  onChange={(e) => setAddForm((f) => ({ ...f, type: e.target.value as 'Income' | 'Expense' }))}
                  className="w-full h-10 border border-slate-200 dark:border-slate-600 rounded-md px-2 text-sm bg-white dark:bg-slate-700 dark:text-white"
                >
                  <option value="Expense">Expense</option>
                  <option value="Income">Income</option>
                </select>
              </div>
              <div className="flex gap-2 shrink-0">
                <button type="submit" className="h-10 px-5 bg-green-500 hover:bg-green-600 text-white rounded-md text-sm font-semibold">
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="h-10 px-3 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 rounded-md text-sm font-semibold"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-end gap-4">
              <div>
                <label className="text-[10px] font-medium text-slate-600 dark:text-slate-400 uppercase block mb-1">Payment Method</label>
                <div className="flex gap-2">
                  {(['Card', 'Cash'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setAddForm((f) => ({ ...f, paymentMethod: m }))}
                      className={`px-4 py-1.5 rounded-md text-xs font-semibold ${
                        addForm.paymentMethod === m
                          ? m === 'Card'
                            ? 'bg-blue-500 text-white'
                            : 'bg-amber-500 text-white'
                          : 'bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {addForm.type === 'Income' ? (
                <div>
                  <label className="text-[10px] font-medium text-slate-600 dark:text-slate-400 uppercase block mb-1">Income Kind (optional)</label>
                  <select
                    value={addForm.incomeKind || ''}
                    onChange={(e) => setAddForm((f) => ({ ...f, incomeKind: (e.target.value || null) as IncomeKind | null }))}
                    className="h-8 border border-slate-200 dark:border-slate-600 rounded-md px-2 text-xs bg-white dark:bg-slate-700 dark:text-white"
                  >
                    <option value="">Auto-classify</option>
                    <option value="earned_salary">Earned Salary</option>
                    <option value="side_income">Side Income</option>
                    <option value="opening_balance">Opening Balance</option>
                    <option value="refund">Refund</option>
                    <option value="loan_advance">Loan / Advance</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="text-[10px] font-medium text-slate-600 dark:text-slate-400 uppercase block mb-1">Budget Bucket (optional)</label>
                  <select
                    value={addForm.budgetBucket || ''}
                    onChange={(e) => setAddForm((f) => ({ ...f, budgetBucket: (e.target.value || null) as BudgetBucket | null }))}
                    className="h-8 border border-slate-200 dark:border-slate-600 rounded-md px-2 text-xs bg-white dark:bg-slate-700 dark:text-white"
                  >
                    <option value="">Auto-classify</option>
                    <option value="essentials">Essentials (60%)</option>
                    <option value="emergency">Savings Goal (10%)</option>
                    <option value="investment">Investment (20%)</option>
                    <option value="entertainment">Entertainment (10%)</option>
                    <option value="debt">Debt</option>
                    <option value="transfer_internal">Internal Transfer</option>
                  </select>
                </div>
              )}

              <div>
                <label className="text-[10px] font-medium text-slate-600 dark:text-slate-400 uppercase block mb-1">Allocation Month (optional)</label>
                <input
                  type="text"
                  value={addForm.allocationMonth || ''}
                  onChange={(e) => setAddForm((f) => ({ ...f, allocationMonth: e.target.value || null }))}
                  placeholder="YYYY-MM (e.g. 2027-01)"
                  className="h-8 w-44 border border-slate-200 dark:border-slate-600 rounded-md px-2 text-xs font-mono bg-white dark:bg-slate-700 dark:text-white"
                />
              </div>
            </div>
          </form>
        )}

        <div className="bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px]">
              <thead>
                <tr className="border-b bg-slate-50 dark:bg-slate-700">
                  <th className="text-left px-3 py-3 text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase whitespace-nowrap">Date</th>
                  <th className="text-left px-3 py-3 text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase">Description</th>
                  <th className="text-left px-3 py-3 text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase whitespace-nowrap">Amount</th>
                  <th className="text-left px-3 py-3 text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase">Type</th>
                  <th className="text-left px-3 py-3 text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase">Method</th>
                  <th className="text-left px-3 py-3 text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase">Actions</th>
                </tr>
              </thead>
              <tbody>
                {monthTransactions.map((tx) => (
                  <DesktopTransactionRow
                    key={tx._id}
                    tx={tx}
                    currentMonthKey={currentMonthKey}
                    showNewMeta={isNewMode}
                    onEdit={() => handleEdit(tx)}
                    onDelete={() => handleDelete(tx._id)}
                    isEditing={editingId === tx._id}
                    form={editForm}
                    onFormChange={setEditForm}
                    onSave={handleEditSave}
                    onCancel={() => setEditingId(null)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          {monthTransactions.length === 0 && (
            <div className="py-16 text-center text-slate-400 dark:text-slate-500">
              <p className="text-sm">No transactions this month</p>
            </div>
          )}
        </div>
      </main>

      {/* Mobile Content */}
      <main className="sm:hidden flex flex-col flex-1 px-4 py-3">
        {!isNewMode && <MobileDashboard transactions={allTransactions} selectedMonth={selectedMonth} selectedYear={selectedYear} />}

        {monthTransactions.length > 0 ? (
          <div className="mt-3">
            {monthTransactions.map((tx) => (
              <MobileTransactionCard
                key={tx._id}
                tx={tx}
                currentMonthKey={currentMonthKey}
                showNewMeta={isNewMode}
                onEdit={() => handleEdit(tx)}
                onDelete={() => handleDelete(tx._id)}
                isEditing={editingId === tx._id}
                form={editForm}
                onFormChange={setEditForm}
                onSave={handleEditSave}
                onCancel={() => setEditingId(null)}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-16 text-slate-400 dark:text-slate-500">
            <p className="text-sm">No transactions this month</p>
            <p className="text-xs mt-1">Tap + to add one</p>
          </div>
        )}
      </main>

      {/* Mobile Add Form */}
      {showAdd && (
        <div className="sm:hidden fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={() => setShowAdd(false)}>
          <div className="absolute bottom-0 left-0 right-0 bg-white dark:bg-slate-800 rounded-t-3xl shadow-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 bg-white dark:bg-slate-800 pt-4 pb-2 px-4 border-b border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-800 dark:text-white">Add Transaction</span>
                <button onClick={() => setShowAdd(false)} className="w-8 h-8 flex items-center justify-center text-slate-400 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700">
                  ✕
                </button>
              </div>
            </div>
            <form onSubmit={handleAdd} className="p-4 space-y-4">
              <div>
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase block mb-2">Date</label>
                <input
                  type="date"
                  value={addForm.date || defaultAddDate}
                  onChange={(e) => setAddForm((f) => ({ ...f, date: e.target.value }))}
                  className="w-full h-12 border border-slate-200 dark:border-slate-600 rounded-xl px-4 text-sm font-mono bg-white dark:bg-slate-700 dark:text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase block mb-2">Description</label>
                <input
                  type="text"
                  value={addForm.description}
                  onChange={(e) => setAddForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="e.g. Carrefour, Salary..."
                  className="w-full h-12 border border-slate-200 dark:border-slate-600 rounded-xl px-4 text-sm bg-white dark:bg-slate-700 dark:text-white"
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase block mb-2">Amount (AED)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={addForm.amount || ''}
                  onChange={(e) => setAddForm((f) => ({ ...f, amount: parseFloat(e.target.value) || 0 }))}
                  placeholder="0.00"
                  className="w-full h-12 border border-slate-200 dark:border-slate-600 rounded-xl px-4 text-sm font-mono bg-white dark:bg-slate-700 dark:text-white"
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase block mb-2">Type</label>
                <div className="flex gap-2">
                  {(['Expense', 'Income'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setAddForm((f) => ({ ...f, type: t }))}
                      className={`flex-1 h-11 rounded-xl text-sm font-semibold ${
                        addForm.type === t
                          ? t === 'Income'
                            ? 'bg-green-500 text-white'
                            : 'bg-red-500 text-white'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase block mb-2">Payment Method</label>
                <div className="flex gap-2">
                  {(['Card', 'Cash'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setAddForm((f) => ({ ...f, paymentMethod: m }))}
                      className={`flex-1 h-11 rounded-xl text-sm font-semibold ${
                        addForm.paymentMethod === m
                          ? m === 'Card'
                            ? 'bg-blue-500 text-white'
                            : 'bg-amber-500 text-white'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
              <button type="submit" className="w-full h-12 bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-xl text-sm font-semibold mt-2">
                Save Transaction
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Close Month Modal */}
      {showCloseModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center" onClick={() => setShowCloseModal(false)}>
          <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 w-full max-w-md mx-4 shadow-2xl border border-slate-200 dark:border-slate-700" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {isNewMode ? `Month-Close Summary — ${selectedMonth} ${selectedYear}` : `Close ${selectedMonth} ${selectedYear}`}
              </h2>
              <button onClick={() => setShowCloseModal(false)} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-400">
                ✕
              </button>
            </div>

            {isNewMode && closePreview ? (
              <div className="space-y-3 mb-5">
                <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-4 border border-slate-200 dark:border-slate-700 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Earned Income</span>
                    <span className="font-mono font-semibold text-green-600 dark:text-green-400">{formatAED(closePreview.earnedIncome)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Real Expenses</span>
                    <span className="font-mono font-semibold text-red-500 dark:text-red-400">{formatAED(closePreview.realExpenses)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">10% Savings Goal</span>
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{formatAED(closePreview.monthlySaveGoal10)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Actual Saved / Surplus</span>
                    <span className={`font-mono font-semibold ${closePreview.actualSavedThisMonth >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                      {closePreview.actualSavedThisMonth < 0 ? '-' : ''}
                      {formatAED(closePreview.actualSavedThisMonth)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t border-slate-200 dark:border-slate-700">
                    <span className="text-slate-600 dark:text-slate-300 font-medium">Goal Status</span>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        closePreview.earnedIncome === 0
                          ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                          : closePreview.goalMet
                          ? 'bg-emerald-500 text-white'
                          : 'bg-rose-500 text-white'
                      }`}
                    >
                      {closePreview.earnedIncome === 0
                        ? 'No Earned Income'
                        : closePreview.goalMet
                        ? `Goal Met (${formatAED(closePreview.actualSavedThisMonth)})`
                        : `Short by ${formatAED(closePreview.shortfallAed)}`}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t border-slate-200 dark:border-slate-700">
                    <span className="text-slate-700 dark:text-slate-200 font-semibold">Closing Cash → {nextMonthName} {nextYearNum}</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {closePreview.closingCash < 0 ? '-' : ''}
                      {formatAED(closePreview.closingCash)}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Confirming saves a snapshot and carries closing cash into <strong>{nextMonthName} {nextYearNum}</strong> as an idempotent <code className="text-[11px]">opening_balance</code> row (excluded from Earned Income).
                </p>
              </div>
            ) : (
              <div className="bg-amber-50 dark:bg-amber-900/20 rounded-xl p-4 mb-4 border border-amber-200 dark:border-amber-800">
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  Closing <strong>{selectedMonth} {selectedYear}</strong> will:
                </p>
                <ul className="text-xs text-amber-600 dark:text-amber-400 mt-2 space-y-1">
                  <li>1. Calculate your net savings (income - expenses)</li>
                  <li>2. Create &quot;OPENING BALANCE&quot; in {nextMonthName} {nextYearNum} automatically</li>
                  <li>3. Set that next month as your default view</li>
                  <li>4. Lock this month from auto-advancing again</li>
                </ul>
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => setShowCloseModal(false)}
                className="flex-1 h-11 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl font-semibold text-sm hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  const res = await db.closeAndAdvance(selectedMonth, selectedYear);
                  setSelectedMonth(res.month);
                  setSelectedYear(res.year);
                  setAllTransactions(db.getAllTransactions());
                  try {
                    localStorage.setItem('preferred_month', `${res.month}-${res.year}`);
                  } catch {}
                  setShowCloseModal(false);
                  setToast({
                    message: `${selectedMonth} closed! Opening balance ${formatAED(res.amount)} carried to ${res.month} ${res.year}`,
                    type: 'success',
                  });
                }}
                className="flex-1 h-11 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-semibold text-sm transition-colors shadow-md"
              >
                {isNewMode ? 'Confirm & Close Month' : 'Close & Advance'}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        @keyframes slide-down {
          from { transform: translate(-50%, -100%); opacity: 0; }
          to { transform: translate(-50%, 0); opacity: 1; }
        }
        .animate-slide-down { animation: slide-down 0.3s ease-out; }
        .scrollbar-hide::-webkit-scrollbar { display: none; }
        .scrollbar-hide { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
