export type TransactionType = 'Income' | 'Expense';
export type PaymentMethod = 'Card' | 'Cash';

export type IncomeKind =
  | 'earned_salary'
  | 'side_income'
  | 'opening_balance'
  | 'refund'
  | 'loan_advance';

export type BudgetBucket =
  | 'essentials'
  | 'emergency'
  | 'investment'
  | 'entertainment'
  | 'debt'
  | 'transfer_internal';

export type DebtCountsToward = 'essentials' | 'investment';

export interface Transaction {
  _id: string;
  _rev?: string;
  date: string;
  description: string;
  amount: number;
  type: TransactionType;
  paymentMethod: PaymentMethod;
  month: string;
  year: number;
  incomeKind?: IncomeKind | null;
  budgetBucket?: BudgetBucket | null;
  allocationMonth?: string | null;
}

export interface MonthSummary {
  month: string;
  year: number;
  totalIncome: number;
  totalExpenses: number;
  netCashflow: number;
  transactionCount: number;
}

export interface SyncStatus {
  syncing: boolean;
  lastSync: number | null;
  error: string | null;
  connected?: boolean;
  queueLength?: number;
}

export interface NewTransaction {
  date: string;
  description: string;
  amount: number;
  type: TransactionType;
  paymentMethod: PaymentMethod;
  incomeKind?: IncomeKind | null;
  budgetBucket?: BudgetBucket | null;
  allocationMonth?: string | null;
}

export interface BudgetSettings {
  reservedUpcomingBills: number;
  monthlySalaryBaseline: number;
  debtCountsToward: DebtCountsToward;
  eurRate: number;
  dzdRate: number;
}

export interface ClosedMonthSnapshot {
  monthKey: string;
  month: string;
  year: number;
  earnedIncome: number;
  realExpenses: number;
  monthlySaveGoal10: number;
  actualSavedThisMonth: number;
  goalMet: boolean;
  shortfallAed: number;
  closingCash: number;
  closedAt: string;
}
