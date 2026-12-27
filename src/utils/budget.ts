import type {
  BudgetBucket,
  BudgetSettings,
  DebtCountsToward,
  IncomeKind,
  Transaction,
} from '../types';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const NEW_BUDGET_START_KEY = '2026-12';

export const DEFAULT_BUDGET_WEIGHTS = {
  essentials: 60,
  emergency: 10,
  investment: 20,
  entertainment: 10,
} as const;

export type AllocationKey = keyof typeof DEFAULT_BUDGET_WEIGHTS;

const TIE_BREAK_ORDER: AllocationKey[] = [
  'emergency',
  'investment',
  'essentials',
  'entertainment',
];

export const DEFAULT_BUDGET_SETTINGS: BudgetSettings = {
  reservedUpcomingBills: 0,
  monthlySalaryBaseline: 5000,
  debtCountsToward: 'essentials',
  eurRate: 4.0,
  dzdRate: 60.0,
};

export function toMonthNumber(month: number | string): number {
  if (typeof month === 'number') return month;
  const idx = MONTH_NAMES.findIndex((m) => m.toLowerCase() === month.trim().toLowerCase());
  return idx >= 0 ? idx + 1 : 0;
}

export function formatMonthKey(year: number, month: number | string): string {
  const m = toMonthNumber(month);
  return `${year}-${String(m).padStart(2, '0')}`;
}

export function parseMonthKey(monthKey: string): { year: number; month: string; monthNumber: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const monthNumber = parseInt(match[2], 10);
  if (monthNumber < 1 || monthNumber > 12) return null;
  return { year, month: MONTH_NAMES[monthNumber - 1], monthNumber };
}

export function isNewBudgetMonth(year: number, month: number | string): boolean {
  return formatMonthKey(year, month) >= NEW_BUDGET_START_KEY;
}

export function getEffectiveMonthKey(tx: Pick<Transaction, 'year' | 'month' | 'date' | 'allocationMonth'>): string {
  if (tx.allocationMonth && /^\d{4}-\d{2}$/.test(tx.allocationMonth.trim())) {
    return tx.allocationMonth.trim();
  }
  const m = toMonthNumber(tx.month);
  if (tx.year && m >= 1 && m <= 12) {
    return formatMonthKey(tx.year, m);
  }
  if (tx.date && /^\d{4}-\d{2}/.test(tx.date)) {
    return tx.date.slice(0, 7);
  }
  return '';
}

function normalizeForMatch(text: string): string {
  return (text || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}

function includesAny(text: string, keywords: string[]): boolean {
  const normalized = normalizeForMatch(text);
  const padded = ` ${normalized} `;
  return keywords.some((kw) => {
    const k = normalizeForMatch(kw);
    if (!k) return false;
    // Use word-boundary matching for short keywords to avoid false hits (e.g., DU inside DUBAI)
    if (k.length <= 3) {
      return padded.includes(` ${k} `);
    }
    return normalized.includes(k);
  });
}

export function classifyIncomeKind(description: string): IncomeKind {
  const upper = (description || '').toUpperCase();
  if (
    includesAny(upper, ['OPENING BALANCE', 'BALANCE FROM', 'BALANCE MASHREQ', 'SAVING FROM'])
  ) {
    return 'opening_balance';
  }
  if (includesAny(upper, ['REFUND'])) {
    return 'refund';
  }
  if (includesAny(upper, ['LOAN', 'BORROW', 'ADVANCE'])) {
    return 'loan_advance';
  }
  if (includesAny(upper, ['SALARY'])) {
    return 'earned_salary';
  }
  return 'side_income';
}

export function classifyBudgetBucket(description: string): BudgetBucket {
  const upper = (description || '').toUpperCase();

  // 1. Debt
  if (
    includesAny(upper, ['TABBY', 'TAMARA', 'TAPPY', 'LOAN', 'TRANSFER CCP', 'TRUSTBANK', 'TRUST BANK'])
  ) {
    return 'debt';
  }

  // 2. Emergency / Savings transfer
  if (includesAny(upper, ['SAVING', 'EMERGENCY', 'WALLET'])) {
    return 'emergency';
  }

  // 3. Investment & Growth
  if (
    includesAny(upper, [
      'COURSE',
      'SUBSCRIPTION',
      'SUBCRIBTION',
      'HOSTING',
      'DOMAIN',
      'INVEST',
      'GOLD',
      'STOCK',
    ])
  ) {
    return 'investment';
  }

  // 4. Essentials (MUST override mall keywords, e.g. Carrefour_DALMA MALL -> essentials)
  if (
    includesAny(upper, [
      'PHARMACY',
      'CARREFOUR',
      'LULU',
      'NESTO',
      'VIVA',
      'MADINA',
      'NOVALEC',
      'DIAPER',
      'PAMPERS',
      'RENT',
      'BAQALA',
      'BAQLA',
      'WIFI',
      'INTERNET',
      'DU',
      'BUS',
      'METRO',
      'NOL',
      'VISA',
      'EID',
      'MEDICAL',
      'INSURANCE',
      'FEES',
      'CHARGES',
      'MAYDAN',
      'CLEARANCE',
    ])
  ) {
    return 'essentials';
  }

  // 5. Entertainment
  if (
    includesAny(upper, [
      'HARDEES',
      'HARDES',
      'AL BAIK',
      'SFC',
      'BURGER',
      'PIZZA',
      'MCDONALD',
      'TALABAT',
      'KEETA',
      'TOYS',
      'MINISO',
      'WEAR MART',
      'DELMA',
      'DALMA',
      'YAS MALL',
      'COIFFEUR',
      'BARBER',
    ])
  ) {
    return 'entertainment';
  }

  // Default for untagged expenses
  return 'essentials';
}

export function resolveIncomeKind(tx: Pick<Transaction, 'description' | 'amount' | 'type' | 'incomeKind'>): IncomeKind | null {
  const isIncome = tx.type === 'Income' || tx.amount > 0;
  if (!isIncome) return null;
  if (tx.incomeKind) return tx.incomeKind;
  return classifyIncomeKind(tx.description);
}

export function resolveBudgetBucket(tx: Pick<Transaction, 'description' | 'amount' | 'type' | 'budgetBucket' | 'incomeKind'>): BudgetBucket {
  if (tx.budgetBucket) return tx.budgetBucket;
  const isIncome = tx.type === 'Income' || tx.amount > 0;
  if (isIncome) {
    const kind = tx.incomeKind || classifyIncomeKind(tx.description);
    if (kind === 'opening_balance') return 'transfer_internal';
    return 'transfer_internal';
  }
  return classifyBudgetBucket(tx.description);
}

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export type AllocationResult = Record<AllocationKey, number>;

export function allocateByFils(
  totalAed: number,
  weights: Record<AllocationKey, number> = DEFAULT_BUDGET_WEIGHTS
): AllocationResult {
  const totalFils = Math.round(totalAed * 100);
  if (!Number.isFinite(totalFils) || totalFils <= 0) {
    return {
      essentials: 0,
      emergency: 0,
      investment: 0,
      entertainment: 0,
    };
  }

  const keys: AllocationKey[] = ['essentials', 'emergency', 'investment', 'entertainment'];
  const totalWeight = keys.reduce((s, k) => s + (weights[k] || 0), 0) || 100;

  const entries = keys.map((key) => {
    const exact = (totalFils * (weights[key] || 0)) / totalWeight;
    const floored = Math.floor(exact);
    const remainder = exact - floored;
    return { key, floored, remainder };
  });

  const sumFloored = entries.reduce((s, e) => s + e.floored, 0);
  let leftover = totalFils - sumFloored;

  // Sort by largest remainder desc, then exact tie-break order: emergency, investment, essentials, entertainment
  const sortedForRemainder = [...entries].sort((a, b) => {
    const diff = b.remainder - a.remainder;
    if (Math.abs(diff) > 1e-9) return diff;
    return TIE_BREAK_ORDER.indexOf(a.key) - TIE_BREAK_ORDER.indexOf(b.key);
  });

  const filsMap: Record<AllocationKey, number> = {
    essentials: 0,
    emergency: 0,
    investment: 0,
    entertainment: 0,
  };
  for (const entry of entries) {
    filsMap[entry.key] = entry.floored;
  }

  let idx = 0;
  while (leftover > 0) {
    const target = sortedForRemainder[idx % sortedForRemainder.length];
    filsMap[target.key] += 1;
    leftover -= 1;
    idx += 1;
  }

  return {
    essentials: filsMap.essentials / 100,
    emergency: filsMap.emergency / 100,
    investment: filsMap.investment / 100,
    entertainment: filsMap.entertainment / 100,
  };
}

/**
 * Converts a total AED amount into target currency using the specified operation
 * and distributes integer cents across the 4 buckets using largest remainder so
 * row sums match the converted total identically (zero 0.01 drift).
 */
export function allocateConvertedByLargestRemainder(
  totalAed: number,
  rate: number,
  mode: 'divide' | 'multiply',
  weights: Record<AllocationKey, number> = DEFAULT_BUDGET_WEIGHTS
): { total: number; buckets: AllocationResult } {
  const safeRate = rate > 0 ? rate : 1;
  const rawTotal = mode === 'divide' ? totalAed / safeRate : totalAed * safeRate;
  const total = round2(Math.max(0, rawTotal));
  return {
    total,
    buckets: allocateByFils(total, weights),
  };
}

export interface MonthBudgetSummary {
  monthKey: string;
  earnedIncome: number;
  openingBalance: number;
  refunds: number;
  loanAdvances: number;
  totalInflows: number;
  totalOutflows: number;
  realExpenses: number;
  availableCash: number;
  reservedUpcomingBills: number;
  freeCashAfterBills: number;
  targetBase: number;
  usingBaseline: boolean;
  monthlySalaryBaseline: number;
  debtCountsToward: DebtCountsToward;
  targets: AllocationResult;
  actuals: AllocationResult;
  rawDebtTotal: number;
  remaining: AllocationResult;
  monthlySaveGoal10: number;
  actualSavedThisMonth: number;
  goalMet: boolean;
  shortfallAed: number;
  eur: { total: number; buckets: AllocationResult };
  dzd: { total: number; buckets: AllocationResult };
  closingCash: number;
}

export function calculateMonthBudget(
  allTransactions: Transaction[],
  year: number,
  month: number | string,
  settings: Partial<BudgetSettings> = {}
): MonthBudgetSummary {
  const monthKey = formatMonthKey(year, month);
  const resolvedSettings: BudgetSettings = {
    ...DEFAULT_BUDGET_SETTINGS,
    ...settings,
  };

  const monthRows = allTransactions.filter(
    (t) =>
      t.description &&
      t.description.trim().length > 0 &&
      t.amount !== 0 &&
      getEffectiveMonthKey(t) === monthKey
  );

  let earnedIncomeFils = 0;
  let openingBalanceFils = 0;
  let refundsFils = 0;
  let loanAdvancesFils = 0;
  let totalInflowsFils = 0;
  let totalOutflowsFils = 0;

  let essentialsFils = 0;
  let emergencyFils = 0;
  let investmentFils = 0;
  let entertainmentFils = 0;
  let debtFils = 0;

  for (const tx of monthRows) {
    const absFils = Math.round(Math.abs(tx.amount) * 100);
    const isInflow = tx.amount > 0;

    if (isInflow) {
      totalInflowsFils += absFils;
      const kind = resolveIncomeKind(tx);
      if (kind === 'opening_balance') {
        openingBalanceFils += absFils;
      } else if (kind === 'refund') {
        refundsFils += absFils;
      } else if (kind === 'loan_advance') {
        loanAdvancesFils += absFils;
      } else {
        // earned_salary + side_income
        earnedIncomeFils += absFils;
      }
    } else {
      totalOutflowsFils += absFils;
      const bucket = resolveBudgetBucket(tx);
      if (bucket === 'debt') {
        debtFils += absFils;
      } else if (bucket === 'emergency') {
        emergencyFils += absFils;
      } else if (bucket === 'investment') {
        investmentFils += absFils;
      } else if (bucket === 'entertainment') {
        entertainmentFils += absFils;
      } else if (bucket === 'transfer_internal') {
        // Internal transfers are excluded from real expenses
      } else {
        essentialsFils += absFils;
      }
    }
  }

  // Real expenses = essentials + debt + entertainment (do NOT count emergency or investment transfers as burned expenses)
  const realExpensesFils = essentialsFils + debtFils + entertainmentFils;
  const availableCashFils = totalInflowsFils - totalOutflowsFils;
  const reservedFils = Math.round((resolvedSettings.reservedUpcomingBills || 0) * 100);
  const freeCashAfterBillsFils = availableCashFils - reservedFils;

  const earnedIncome = earnedIncomeFils / 100;
  const usingBaseline = earnedIncomeFils <= 0;
  const targetBase = usingBaseline
    ? Math.max(0, round2(resolvedSettings.monthlySalaryBaseline || 5000))
    : earnedIncome;

  const targets = allocateByFils(targetBase, DEFAULT_BUDGET_WEIGHTS);
  const monthlySaveGoal10 = allocateByFils(earnedIncome, DEFAULT_BUDGET_WEIGHTS).emergency;

  // Debt toggle: count toward 60% essentials (default) or 20% investment
  const actualEssentialsFils =
    essentialsFils + (resolvedSettings.debtCountsToward === 'essentials' ? debtFils : 0);
  const actualInvestmentFils =
    investmentFils + (resolvedSettings.debtCountsToward === 'investment' ? debtFils : 0);

  const actuals: AllocationResult = {
    essentials: actualEssentialsFils / 100,
    emergency: emergencyFils / 100,
    investment: actualInvestmentFils / 100,
    entertainment: entertainmentFils / 100,
  };

  const remaining: AllocationResult = {
    essentials: round2(targets.essentials - actuals.essentials),
    emergency: round2(targets.emergency - actuals.emergency),
    investment: round2(targets.investment - actuals.investment),
    entertainment: round2(targets.entertainment - actuals.entertainment),
  };

  const actualSavedThisMonth = (earnedIncomeFils - realExpensesFils) / 100;
  const goalDiffFils = (earnedIncomeFils - realExpensesFils) - Math.round(monthlySaveGoal10 * 100);
  const goalMet = earnedIncomeFils > 0 && goalDiffFils >= 0;
  const shortfallAed = goalMet ? 0 : Math.max(0, Math.abs(goalDiffFils) / 100);

  const eur = allocateConvertedByLargestRemainder(
    targetBase,
    resolvedSettings.eurRate,
    'divide',
    DEFAULT_BUDGET_WEIGHTS
  );
  const dzd = allocateConvertedByLargestRemainder(
    targetBase,
    resolvedSettings.dzdRate,
    'multiply',
    DEFAULT_BUDGET_WEIGHTS
  );

  return {
    monthKey,
    earnedIncome,
    openingBalance: openingBalanceFils / 100,
    refunds: refundsFils / 100,
    loanAdvances: loanAdvancesFils / 100,
    totalInflows: totalInflowsFils / 100,
    totalOutflows: totalOutflowsFils / 100,
    realExpenses: realExpensesFils / 100,
    availableCash: availableCashFils / 100,
    reservedUpcomingBills: reservedFils / 100,
    freeCashAfterBills: freeCashAfterBillsFils / 100,
    targetBase,
    usingBaseline,
    monthlySalaryBaseline: resolvedSettings.monthlySalaryBaseline,
    debtCountsToward: resolvedSettings.debtCountsToward,
    targets,
    actuals,
    rawDebtTotal: debtFils / 100,
    remaining,
    monthlySaveGoal10,
    actualSavedThisMonth,
    goalMet,
    shortfallAed,
    eur,
    dzd,
    closingCash: availableCashFils / 100,
  };
}

export interface ExpenseClassification {
  bucket: AllocationKey;
  isAutoFallback: boolean;
}

const CARD_EMERGENCY_KEYWORDS = ['SAVING', 'EMERGENCY', 'WALLET', 'RESERVE'];
const CARD_INVESTMENT_KEYWORDS = [
  'COURSE',
  'SUBSCRIPTION',
  'SUBCRIBTION',
  'HOSTING',
  'DOMAIN',
  'INVEST',
  'GOLD',
  'STOCK',
  'TOOL',
  'SOFTWARE',
  'CLOUDFLARE',
  'OPENAI',
  'CLAUDE',
];
const CARD_ESSENTIALS_KEYWORDS = [
  'RENT',
  'CARREFOUR',
  'LULU',
  'NESTO',
  'VIVA',
  'MADINA',
  'BAQALA',
  'BAQLA',
  'GROCER',
  'FOOD STUFF',
  'PHARMACY',
  'MEDICAL',
  'CLINIC',
  'DENTAL',
  'INSURANCE',
  'NOVALAC',
  'NOVALEC',
  'DIAPER',
  'PAMPERS',
  'BABY MILK',
  'WIFI',
  'INTERNET',
  'ETISALAT',
  'DU',
  'MOBILE',
  'ELECTRIC',
  'WATER',
  'UTILITY',
  'BUS',
  'METRO',
  'NOL',
  'TRANSPORT',
  'FUEL',
  'PETROL',
  'VISA',
  'EID',
  'EMIRATES ID',
  'FEES',
  'CHARGES',
  'MAYDAN',
  'CLEARANCE',
  'TABBY',
  'TAMARA',
  'TAPPY',
  'LOAN',
  'DEBT',
  'BNPL',
  'TRANSFER CCP',
  'TRUSTBANK',
  'TRUST BANK',
];
const CARD_ENTERTAINMENT_KEYWORDS = [
  'HARDEES',
  'HARDES',
  'AL BAIK',
  'SFC',
  'KFC',
  'BURGER',
  'PIZZA',
  'MCDONALD',
  'RESTAURANT',
  'CAFE',
  'COFFEE',
  'TALABAT',
  'KEETA',
  'NOON FOOD',
  'DELIVERY',
  'TOYS',
  'MINISO',
  'WEAR MART',
  'DALMA',
  'DELMA',
  'YAS MALL',
  'MALL',
  'CINEMA',
  'BARBER',
  'COIFFEUR',
  'GIFT',
  'ENTERTAINMENT',
  'TAXI',
  'UBER',
  'CAREEM',
];

/**
 * Maps any Expense transaction into one of the 4 Savings Allocation buckets
 * (`essentials`, `emergency`, `investment`, `entertainment`) with zero lost rows.
 * Respects manual `tx.budgetBucket` first; checks both `tx.category` and `tx.description`.
 */
export function classifyExpenseBucket(
  tx: Pick<Transaction, 'description' | 'budgetBucket'> & { category?: string | null }
): ExpenseClassification {
  if (tx.budgetBucket) {
    if (tx.budgetBucket === 'emergency') return { bucket: 'emergency', isAutoFallback: false };
    if (tx.budgetBucket === 'investment') return { bucket: 'investment', isAutoFallback: false };
    if (tx.budgetBucket === 'entertainment') return { bucket: 'entertainment', isAutoFallback: false };
    // essentials, debt, or transfer_internal fold into essentials for strict 4-row reconciliation
    return { bucket: 'essentials', isAutoFallback: false };
  }

  const combined = `${tx.category || ''} ${tx.description || ''}`;

  if (includesAny(combined, CARD_EMERGENCY_KEYWORDS)) {
    return { bucket: 'emergency', isAutoFallback: false };
  }
  if (includesAny(combined, CARD_INVESTMENT_KEYWORDS)) {
    return { bucket: 'investment', isAutoFallback: false };
  }
  // Essentials MUST override mall keywords (e.g., Carrefour_DALMA MALL -> essentials)
  if (includesAny(combined, CARD_ESSENTIALS_KEYWORDS)) {
    return { bucket: 'essentials', isAutoFallback: false };
  }
  if (includesAny(combined, CARD_ENTERTAINMENT_KEYWORDS)) {
    return { bucket: 'entertainment', isAutoFallback: false };
  }

  return { bucket: 'essentials', isAutoFallback: true };
}

export interface SavingsCardItem {
  tx: Transaction;
  amountAbs: number;
  isAutoFallback: boolean;
}

export interface SavingsCardSummary {
  totalIncome: number;
  totalExpenses: number;
  dispatched: AllocationResult;
  realSpent: AllocationResult;
  realSpentTotal: number;
  itemsByBucket: Record<AllocationKey, SavingsCardItem[]>;
  emergencyTransferred: number;
  realSavedAmount: number;
  realSavingPct: number | null;
  tenPercentGoal: number;
  reconciliationDiff: number;
  footerText: string;
}

export function calculateSavingsAllocationCard(
  monthTransactions: Array<Transaction & { category?: string | null }>
): SavingsCardSummary {
  let totalIncomeFils = 0;
  let totalExpensesFils = 0;

  const bucketFils: Record<AllocationKey, number> = {
    essentials: 0,
    emergency: 0,
    investment: 0,
    entertainment: 0,
  };

  const itemsByBucket: Record<AllocationKey, SavingsCardItem[]> = {
    essentials: [],
    emergency: [],
    investment: [],
    entertainment: [],
  };

  for (const tx of monthTransactions) {
    if (!tx.description || tx.description.trim().length === 0 || tx.amount === 0) continue;
    const absFils = Math.round(Math.abs(tx.amount) * 100);
    const isExpense = tx.type === 'Expense' || tx.amount < 0;

    if (!isExpense) {
      totalIncomeFils += absFils;
    } else {
      totalExpensesFils += absFils;
      const { bucket, isAutoFallback } = classifyExpenseBucket(tx);
      bucketFils[bucket] += absFils;
      itemsByBucket[bucket].push({
        tx,
        amountAbs: absFils / 100,
        isAutoFallback,
      });
    }
  }

  const totalIncome = totalIncomeFils / 100;
  const totalExpenses = totalExpensesFils / 100;
  const dispatched =
    totalIncomeFils > 0
      ? allocateByFils(totalIncome, DEFAULT_BUDGET_WEIGHTS)
      : { essentials: 0, emergency: 0, investment: 0, entertainment: 0 };

  const realSpent: AllocationResult = {
    essentials: bucketFils.essentials / 100,
    emergency: bucketFils.emergency / 100,
    investment: bucketFils.investment / 100,
    entertainment: bucketFils.entertainment / 100,
  };

  const realSpentTotalFils =
    bucketFils.essentials +
    bucketFils.emergency +
    bucketFils.investment +
    bucketFils.entertainment;
  const realSpentTotal = realSpentTotalFils / 100;
  const reconciliationDiff = Math.abs(realSpentTotalFils - totalExpensesFils) / 100;

  const emergencyTransferredFils = bucketFils.emergency;
  const emergencyTransferred = emergencyTransferredFils / 100;

  const realSavedFils = (totalIncomeFils - totalExpensesFils) + emergencyTransferredFils;
  const realSavedAmount = realSavedFils / 100;
  const realSavingPct = totalIncomeFils > 0 ? (realSavedFils / totalIncomeFils) * 100 : null;
  const tenPercentGoal = Math.round(totalIncome * 0.1 * 100) / 100;

  let footerText = '';
  if (totalIncome <= 0) {
    footerText = 'Real Saving: -- (no income recorded this month)';
  } else if (realSavedAmount <= 0) {
    footerText = `Real Saving: ${realSavingPct!.toFixed(1)}% (AED ${realSavedAmount.toFixed(2)}) — Saving not possible (Deficit: AED ${Math.abs(realSavedAmount).toFixed(2)})`;
  } else if (realSavedAmount >= tenPercentGoal) {
    footerText = `Real Saving: ${realSavingPct!.toFixed(1)}% (AED ${realSavedAmount.toFixed(2)}) — 10% Goal Met (Target: AED ${tenPercentGoal.toFixed(2)})`;
  } else {
    footerText = `Real Saving: ${realSavingPct!.toFixed(1)}% (AED ${realSavedAmount.toFixed(2)}) — Short of 10% Goal by AED ${(tenPercentGoal - realSavedAmount).toFixed(2)}`;
  }

  if (totalIncome > 0 && emergencyTransferred > 0) {
    footerText += ` · incl. AED ${emergencyTransferred.toFixed(2)} moved to Emergency`;
  }

  return {
    totalIncome,
    totalExpenses,
    dispatched,
    realSpent,
    realSpentTotal,
    itemsByBucket,
    emergencyTransferred,
    realSavedAmount,
    realSavingPct,
    tenPercentGoal,
    reconciliationDiff,
    footerText,
  };
}
