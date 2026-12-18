export type CompanyCode = 'SVJ' | 'JAYAM' | string;

export type LedgerTab = 'ADVANCE' | 'EMI' | 'RECEIPTS';

export type ViewMode = 'SINGLE' | 'MULTI';

export type StatusFilter = 'ALL' | 'DUE' | 'CLEARED';

export type ReportFormat = 'EXCEL' | 'PDF' | 'BOTH';

export interface Worker {
  id: string;
  companyId: string;
  refNo: number;
  name: string;
  company: CompanyCode;
  sheetName: string;
  createdByName?: string;
  createdByEmail?: string;
  createdByRole?: 'admin' | 'staff';
  createdAt?: string;
  updatedByName?: string;
  updatedByEmail?: string;
  updatedByRole?: 'admin' | 'staff';
  updatedAt?: string;
}

export interface LedgerBlock {
  blockId: string;
  workerId: string;
  companyId?: string;
  workerName: string;
  refNo: number;
  company: CompanyCode;
  sheetName: string;
  slNo: number;
  advanceName: string;
  date: string; // DD/MM/YYYY
  isoDate: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. Apr-2025
  amount: number;
  interest: number;
  emi: number;
  installments: number;
  recovered: number;
  deductedFromSalary: number;
  directReceipts: number;
  noRecovery: boolean;
  remarks: string;
  enteredByName?: string;
  enteredByEmail?: string;
  enteredByRole?: 'admin' | 'staff';
  enteredAt?: string;
  updatedByName?: string;
  updatedByEmail?: string;
  updatedByRole?: 'admin' | 'staff';
  updatedAt?: string;
}

export interface WorkerStats {
  blocks: LedgerBlock[];
  totalAdvance: number;
  totalInterest: number;
  totalRecovered: number;
  deductedSalary: number;
  directReceipts: number;
  totalDue: number;
}

export interface MonthDefinition {
  key: string; // YYYY-MM
  label: string; // Apr-2025
  shortLabel: string; // Apr
}
