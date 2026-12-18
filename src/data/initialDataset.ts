import type { LedgerBlock, MonthDefinition, Worker, WorkerStats } from '../types/ledger';
import { JAYAM_ROSTER_SEED, SVJ_ROSTER_SEED } from './rosterSeed';

export const ADVANCE_TYPES = [
  'Salary Advance',
  'Festival Advance',
  'Travel / Ticket Advance',
  'Mess / Food Advance',
  'Site Cash Advance',
  'Medical / Emergency Advance'
];

export const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
] as const;

export const MONTHS_FY2526: MonthDefinition[] = [
  { key: '2025-04', label: 'Apr-2025', shortLabel: 'Apr' },
  { key: '2025-05', label: 'May-2025', shortLabel: 'May' },
  { key: '2025-06', label: 'Jun-2025', shortLabel: 'Jun' },
  { key: '2025-07', label: 'Jul-2025', shortLabel: 'Jul' },
  { key: '2025-08', label: 'Aug-2025', shortLabel: 'Aug' },
  { key: '2025-09', label: 'Sep-2025', shortLabel: 'Sep' },
  { key: '2025-10', label: 'Oct-2025', shortLabel: 'Oct' },
  { key: '2025-11', label: 'Nov-2025', shortLabel: 'Nov' },
  { key: '2025-12', label: 'Dec-2025', shortLabel: 'Dec' },
  { key: '2026-01', label: 'Jan-2026', shortLabel: 'Jan' },
  { key: '2026-02', label: 'Feb-2026', shortLabel: 'Feb' },
  { key: '2026-03', label: 'Mar-2026', shortLabel: 'Mar' }
];

export function getSystemMonthInfo(now: Date = new Date()): {
  isoDate: string;
  monthKey: string;
  monthLabel: string;
  shortLabel: string;
} {
  const yyyy = String(now.getFullYear());
  const mmIdx = now.getMonth();
  const mm = String(mmIdx + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const shortLabel = SHORT_MONTHS[mmIdx];
  return {
    isoDate: `${yyyy}-${mm}-${dd}`,
    monthKey: `${yyyy}-${mm}`,
    monthLabel: `${shortLabel}-${yyyy}`,
    shortLabel
  };
}

export function formatMonthLabelFromIso(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})/);
  if (!match) return getSystemMonthInfo().monthLabel;
  const yyyy = match[1];
  const mIdx = Number(match[2]) - 1;
  const shortLabel = SHORT_MONTHS[mIdx] ?? 'Jan';
  return `${shortLabel}-${yyyy}`;
}

export function buildAvailableMonths(blocks: LedgerBlock[]): MonthDefinition[] {
  const byKey = new Map<string, MonthDefinition>();
  for (const m of MONTHS_FY2526) {
    byKey.set(m.key, m);
  }
  const sys = getSystemMonthInfo();
  if (!byKey.has(sys.monthKey)) {
    byKey.set(sys.monthKey, {
      key: sys.monthKey,
      label: sys.monthLabel,
      shortLabel: sys.shortLabel
    });
  }
  for (const b of blocks) {
    if (b.monthKey && !byKey.has(b.monthKey)) {
      const mIdx = Number(b.monthKey.split('-')[1]) - 1;
      const shortLabel = SHORT_MONTHS[mIdx] ?? b.monthKey;
      const yyyy = b.monthKey.split('-')[0] ?? '';
      byKey.set(b.monthKey, {
        key: b.monthKey,
        label: b.monthLabel || `${shortLabel}-${yyyy}`,
        shortLabel
      });
    }
  }
  return Array.from(byKey.values()).sort((a, b) => a.key.localeCompare(b.key));
}

const moneyFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

export function formatMoney(num: number | undefined | null): string {
  return moneyFormatter.format(Number(num || 0));
}


export function normalizeCompanyCode(company: string | undefined | null): string {
  const upper = String(company ?? '').trim().toUpperCase();
  if (!upper) return '';
  if (upper === 'JEI' || upper === 'JAYAM') return 'JAYAM';
  return upper;
}

export function inferCompanyFromId(rawId: string | undefined | null, fallback = 'SVJ'): string {
  const clean = String(rawId ?? '').trim().toUpperCase();
  if (clean) {
    if (clean.startsWith('JEI') || clean.startsWith('JAYAM')) return 'JAYAM';
    if (clean.startsWith('SVJ')) return 'SVJ';
    const prefixMatch = clean.match(/^([A-Z]{2,12}?)(?:B?\d|[-_])/);
    if (prefixMatch?.[1]) {
      return normalizeCompanyCode(prefixMatch[1]);
    }
  }
  return normalizeCompanyCode(fallback) || 'SVJ';
}

export function formatCompanyId(
  company: string | undefined | null,
  refNo: number,
  existing?: string | null
): string {
  const normalizedComp = normalizeCompanyCode(company) || 'SVJ';
  const raw = String(existing ?? '').trim().toUpperCase();
  if (raw) {
    return raw.replace(/^JEI(?=[-_0-9])/, 'JAYAM');
  }
  return `${normalizedComp}-${String(Math.max(1, refNo)).padStart(3, '0')}`;
}

export function buildInitialDataset(): { workers: Worker[]; blocks: LedgerBlock[] } {
  const workers: Worker[] = [];
  let seq = 1;

  for (const [companyId, name] of SVJ_ROSTER_SEED) {
    workers.push({
      id: `W-${companyId}`,
      companyId,
      refNo: seq,
      name: name.trim().toUpperCase(),
      company: 'SVJ',
      sheetName: `Sheet-${String(Math.ceil(seq / 20)).padStart(2, '0')} (SVJ)`
    });
    seq++;
  }

  let jayamSeq = 1;
  for (const [companyId, name] of JAYAM_ROSTER_SEED) {
    workers.push({
      id: `W-${companyId}`,
      companyId,
      refNo: seq,
      name: name.trim().toUpperCase(),
      company: 'JAYAM',
      sheetName: `Sheet-${String(Math.ceil(jayamSeq / 20)).padStart(2, '0')} (JAYAM)`
    });
    seq++;
    jayamSeq++;
  }

  return { workers, blocks: [] };
}

/**
 * Single-pass O(blocks.length) indexer so employee stats lookup is instant O(1).
 */
export function buildWorkerStatsIndex(blocks: LedgerBlock[]): Map<string, WorkerStats> {
  const map = new Map<string, WorkerStats>();
  for (const b of blocks) {
    let entry = map.get(b.workerId);
    if (!entry) {
      entry = {
        blocks: [],
        totalAdvance: 0,
        totalInterest: 0,
        totalRecovered: 0,
        deductedSalary: 0,
        directReceipts: 0,
        totalDue: 0
      };
      map.set(b.workerId, entry);
    }
    entry.blocks.push(b);
    entry.totalAdvance += b.amount;
    entry.totalInterest += b.interest;
    entry.totalRecovered += b.recovered;
    entry.deductedSalary += b.deductedFromSalary;
    entry.directReceipts += b.directReceipts;
  }

  for (const entry of map.values()) {
    entry.totalDue = Math.max(0, entry.totalAdvance + entry.totalInterest - entry.totalRecovered);
  }
  return map;
}

export const EMPTY_WORKER_STATS: WorkerStats = {
  blocks: [],
  totalAdvance: 0,
  totalInterest: 0,
  totalRecovered: 0,
  deductedSalary: 0,
  directReceipts: 0,
  totalDue: 0
};
