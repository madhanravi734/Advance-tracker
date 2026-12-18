import * as XLSX from 'xlsx';
import {
  buildInitialDataset,
  formatCompanyId,
  getSystemMonthInfo,
  inferCompanyFromId,
  MONTHS_FY2526,
  normalizeCompanyCode
} from '../data/initialDataset';
import type { LedgerBlock, Worker } from '../types/ledger';

const STORAGE_KEY = 'advance_tracker_ledger_v2';
const LEGACY_STORAGE_KEY = 'advance_tracker_ledger_v1';
const OFFLINE_SYNC_QUEUE_KEY = 'advance_tracker_offline_sync_queue_v1';

const LEGACY_DUMMY_EMAILS = new Set([
  'ramesh.site@svjlasertech.com',
  'suresh.acc@svjlasertech.com'
]);

export interface OfflineSyncOp {
  id: string;
  url: string;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  createdAt: string;
}

interface StoredLedger {
  workers: Worker[];
  blocks: LedgerBlock[];
}

function cleanDummyWorkerAudit(w: Worker): Worker {
  const next = { ...w };
  if (next.createdByEmail && LEGACY_DUMMY_EMAILS.has(next.createdByEmail.toLowerCase())) {
    delete next.createdByName;
    delete next.createdByEmail;
    delete next.createdByRole;
    delete next.createdAt;
  }
  if (next.updatedByEmail && LEGACY_DUMMY_EMAILS.has(next.updatedByEmail.toLowerCase())) {
    delete next.updatedByName;
    delete next.updatedByEmail;
    delete next.updatedByRole;
    delete next.updatedAt;
  }
  return next;
}

function cleanDummyBlockAudit(b: LedgerBlock): LedgerBlock {
  const next = { ...b };
  if (next.enteredByEmail && LEGACY_DUMMY_EMAILS.has(next.enteredByEmail.toLowerCase())) {
    delete next.enteredByName;
    delete next.enteredByEmail;
    delete next.enteredByRole;
    delete next.enteredAt;
  }
  if (next.updatedByEmail && LEGACY_DUMMY_EMAILS.has(next.updatedByEmail.toLowerCase())) {
    delete next.updatedByName;
    delete next.updatedByEmail;
    delete next.updatedByRole;
    delete next.updatedAt;
  }
  return next;
}

export function normalizeLedgerData(workers: Worker[], blocks: LedgerBlock[]): StoredLedger {
  const workerIdToCompanyId = new Map<string, string>();
  const normalizedWorkers = workers.map((w) => {
    const company = normalizeCompanyCode(w.company);
    const companyId = formatCompanyId(company, w.refNo, w.companyId);
    const sheetName = String(w.sheetName || `Sheet-01 (${company})`).replace(/\(JEI\)/gi, '(JAYAM)');
    workerIdToCompanyId.set(w.id, companyId);
    return cleanDummyWorkerAudit({
      ...w,
      company,
      companyId,
      sheetName
    });
  });

  const normalizedBlocks = blocks.map((b) => {
    const company = normalizeCompanyCode(b.company);
    const companyId =
      workerIdToCompanyId.get(b.workerId) ?? formatCompanyId(company, b.refNo, b.companyId);
    const sheetName = String(b.sheetName || `Sheet-01 (${company})`).replace(/\(JEI\)/gi, '(JAYAM)');
    return cleanDummyBlockAudit({
      ...b,
      company,
      companyId,
      sheetName
    });
  });

  return { workers: normalizedWorkers, blocks: normalizedBlocks };
}

export function loadPersistedLedger(): StoredLedger {
  try {
    if (localStorage.getItem(LEGACY_STORAGE_KEY)) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return buildInitialDataset();
    }
    const parsed = JSON.parse(raw) as StoredLedger;
    if (Array.isArray(parsed.workers) && Array.isArray(parsed.blocks) && parsed.workers.length > 0) {
      const normalized = normalizeLedgerData(parsed.workers, parsed.blocks);
      const hasOfficialRoster = normalized.workers.some((w) => /^W-(?:SVJB|JEIB)/.test(w.id));
      if (!hasOfficialRoster) {
        const fresh = buildInitialDataset();
        persistLedger(fresh.workers, fresh.blocks);
        return fresh;
      }
      return normalized;
    }
  } catch {
    // Fall back to default dataset
  }
  return buildInitialDataset();
}

export function persistLedger(workers: Worker[], blocks: LedgerBlock[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ workers, blocks }));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetPersistedLedger(): StoredLedger {
  const initial = buildInitialDataset();
  persistLedger(initial.workers, initial.blocks);
  return initial;
}

export function loadOfflineSyncQueue(): OfflineSyncOp[] {
  try {
    const raw = localStorage.getItem(OFFLINE_SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineSyncOp(op: Omit<OfflineSyncOp, 'id' | 'createdAt'>): number {
  const queue = loadOfflineSyncQueue();
  queue.push({
    ...op,
    id: `SYNC-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString()
  });
  try {
    localStorage.setItem(OFFLINE_SYNC_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore quota errors
  }
  return queue.length;
}

export async function flushOfflineSyncQueue(token: string): Promise<{
  synced: number;
  remaining: number;
}> {
  const queue = loadOfflineSyncQueue();
  if (queue.length === 0) return { synced: 0, remaining: 0 };

  const remaining: OfflineSyncOp[] = [];
  let synced = 0;

  for (let i = 0; i < queue.length; i++) {
    const op = queue[i];
    try {
      const res = await fetch(op.url, {
        method: op.method,
        headers: {
          ...(op.body ? { 'Content-Type': 'application/json' } : {}),
          Authorization: `Bearer ${token}`
        },
        ...(op.body ? { body: JSON.stringify(op.body) } : {})
      });
      if (!res.ok && res.status >= 500) {
        remaining.push(...queue.slice(i));
        break;
      }
      synced++;
    } catch {
      remaining.push(...queue.slice(i));
      break;
    }
  }

  try {
    localStorage.setItem(OFFLINE_SYNC_QUEUE_KEY, JSON.stringify(remaining));
  } catch {
    // Ignore quota errors
  }
  return { synced, remaining: remaining.length };
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseCleanNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '')
    .replace(/[₹,\s]/g, '')
    .replace(/^rs\.?/i, '')
    .trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseExcelDate(val: unknown): { dateStr: string; isoDate: string; monthKey: string; monthLabel: string } {
  const sys = getSystemMonthInfo();
  const [yyyySys, mmSys, ddSys] = sys.isoDate.split('-');
  const fallback = {
    dateStr: `${ddSys}/${mmSys}/${yyyySys}`,
    isoDate: sys.isoDate,
    monthKey: sys.monthKey,
    monthLabel: sys.monthLabel
  };

  if (typeof val === 'number' && val > 20000) {
    const d = XLSX.SSF.parse_date_code(val);
    if (d && d.y && d.m && d.d) {
      const mm = String(d.m).padStart(2, '0');
      const dd = String(d.d).padStart(2, '0');
      const monthKey = `${d.y}-${mm}`;
      const mObj = MONTHS_FY2526.find((m) => m.key === monthKey);
      return {
        dateStr: `${dd}/${mm}/${d.y}`,
        isoDate: `${d.y}-${mm}-${dd}`,
        monthKey,
        monthLabel: mObj ? mObj.label : monthKey
      };
    }
  }

  const s = String(val ?? '').trim();
  if (!s) return fallback;

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3];
    const monthKey = `${yyyy}-${mm}`;
    const mObj = MONTHS_FY2526.find((m) => m.key === monthKey);
    return {
      dateStr: `${dd}/${mm}/${yyyy}`,
      isoDate: `${yyyy}-${mm}-${dd}`,
      monthKey,
      monthLabel: mObj ? mObj.label : monthKey
    };
  }

  // YYYY-MM-DD
  const ymd = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymd) {
    const yyyy = ymd[1];
    const mm = ymd[2].padStart(2, '0');
    const dd = ymd[3].padStart(2, '0');
    const monthKey = `${yyyy}-${mm}`;
    const mObj = MONTHS_FY2526.find((m) => m.key === monthKey);
    return {
      dateStr: `${dd}/${mm}/${yyyy}`,
      isoDate: `${yyyy}-${mm}-${dd}`,
      monthKey,
      monthLabel: mObj ? mObj.label : monthKey
    };
  }

  return fallback;
}

function isHonorificToken(val: string): boolean {
  const cleaned = val.trim().toLowerCase().replace(/\./g, '');
  return (
    cleaned === 'mr' ||
    cleaned === 'mrs' ||
    cleaned === 'ms' ||
    cleaned === 'miss' ||
    cleaned === 'shri' ||
    cleaned === 'smt' ||
    cleaned === 'dr'
  );
}

function looksLikeEmployeeId(val: string): boolean {
  const s = val.trim().toUpperCase();
  if (!s || s.length < 3 || s.length > 24 || /\s/.test(s)) return false;
  return /^(?:JEI|JAYAM|SVJ|[A-Z]{2,10})[A-Z0-9_-]*\d+[A-Z0-9]*$/.test(s);
}

interface ParsedSpreadsheetRow {
  rawCompanyId: string;
  workerName: string;
  explicitCompany: string;
  refNoInput: number;
  sheetNameInput: string;
  amount: number;
  interest: number;
  recovered: number;
  deductedFromSalary: number;
  directReceipts: number;
  emi: number;
  dateVal: unknown;
  slNoInput: number;
  advanceName: string;
  remarks: string;
}

function parseSpreadsheetRows(sheet: XLSX.WorkSheet): ParsedSpreadsheetRow[] {
  const rows2D = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  const nonEmptyRows = rows2D.filter((r) =>
    Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== '')
  );
  if (nonEmptyRows.length === 0) return [];

  const firstRow = nonEmptyRows[0] ?? [];
  const firstRowStrings = firstRow.map((c) => normalizeHeader(String(c ?? '')));
  const headerKeywordSet = new Set([
    'workername',
    'employeename',
    'empname',
    'staffname',
    'fullname',
    'name',
    'employee',
    'worker',
    'companyid',
    'employeeid',
    'empid',
    'empcode',
    'employeecode',
    'workercode',
    'code',
    'id',
    'idno',
    'company',
    'unit',
    'organization',
    'amount',
    'amountpaid',
    'advance',
    'openingbalance',
    'openingbal',
    'opening',
    'balance',
    'balancedue',
    'due',
    'recovered',
    'totalrecovered',
    'date',
    'slno',
    'remarks'
  ]);

  const firstRowHasIdValue = firstRow.some((c) => looksLikeEmployeeId(String(c ?? '')));
  const firstRowHeaderHits = firstRowStrings.filter((h) => headerKeywordSet.has(h)).length;
  const hasHeaderRow = !firstRowHasIdValue && firstRowHeaderHits >= 1;

  if (hasHeaderRow) {
    const objRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    const results: ParsedSpreadsheetRow[] = [];

    for (const raw of objRows) {
      const normalized: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(raw)) {
        normalized[normalizeHeader(k)] = v;
      }

      let rawCompanyId = String(
        normalized.companyid ??
          normalized.employeeid ??
          normalized.empid ??
          normalized.empcode ??
          normalized.employeecode ??
          normalized.workercode ??
          normalized.staffid ??
          normalized.idno ??
          normalized.id ??
          normalized.code ??
          normalized.badgeno ??
          ''
      )
        .trim()
        .toUpperCase();

      if (!rawCompanyId) {
        for (const v of Object.values(raw)) {
          const cand = String(v ?? '').trim();
          if (looksLikeEmployeeId(cand)) {
            rawCompanyId = cand.toUpperCase();
            break;
          }
        }
      }

      const workerName = String(
        normalized.workername ??
          normalized.employeename ??
          normalized.empname ??
          normalized.staffname ??
          normalized.fullname ??
          normalized.name ??
          normalized.employee ??
          normalized.worker ??
          ''
      ).trim();

      if (!workerName && !rawCompanyId) continue;
      if (!workerName) continue;

      const explicitCompany = normalizeCompanyCode(
        String(
          normalized.company ??
            normalized.companyname ??
            normalized.unit ??
            normalized.org ??
            normalized.organization ??
            normalized.organisation ??
            ''
        )
      );

      const openingBalanceRaw =
        normalized.openingbalance ??
        normalized.openingbal ??
        normalized.opening ??
        normalized.balancedue ??
        normalized.balance ??
        normalized.due;
      const isOpeningBalanceSheet =
        openingBalanceRaw !== undefined &&
        normalized.amountpaid === undefined &&
        normalized.amount === undefined &&
        normalized.advance === undefined;

      const amount = parseCleanNumber(
        normalized.amountpaid ?? normalized.amount ?? normalized.advance ?? openingBalanceRaw
      );
      const interest = parseCleanNumber(normalized.interest ?? normalized.interestamt);
      const recovered = parseCleanNumber(normalized.totalrecovered ?? normalized.recovered);
      const deductedFromSalary =
        parseCleanNumber(normalized.deductedfromsalary ?? normalized.salarydeduction) ||
        (recovered > 0 ? Math.round(recovered * 0.85) : 0);
      const directReceipts =
        parseCleanNumber(normalized.directreceipts ?? normalized.receipts) ||
        Math.max(0, recovered - deductedFromSalary);
      const emi =
        parseCleanNumber(normalized.emi ?? normalized.instlamount ?? normalized.monthlydeduction) ||
        (amount > 0 ? amount + interest : 0);

      const defaultAdvanceName = isOpeningBalanceSheet ? 'Opening Balance' : 'Salary Advance';
      const defaultRemarks = isOpeningBalanceSheet
        ? 'Opening Balance'
        : 'Imported from spreadsheet';

      results.push({
        rawCompanyId,
        workerName,
        explicitCompany,
        refNoInput: parseCleanNumber(normalized.refno ?? normalized.ref ?? normalized.srno),
        sheetNameInput: String(normalized.sheet ?? normalized.sheetname ?? '').trim(),
        amount,
        interest,
        recovered,
        deductedFromSalary,
        directReceipts,
        emi,
        dateVal: normalized.date ?? normalized.voucherdate ?? '',
        slNoInput: parseCleanNumber(normalized.slno),
        advanceName:
          String(normalized.advancename ?? normalized.type ?? defaultAdvanceName).trim() ||
          defaultAdvanceName,
        remarks:
          String(normalized.remarks ?? normalized.remark ?? defaultRemarks).trim() ||
          defaultRemarks
      });
    }
    return results;
  }

  // Headerless sheet (e.g. JEIB001 | | Mr | SUMIT-OLD or SVJB001 | AJOY)
  const results: ParsedSpreadsheetRow[] = [];
  for (const row of nonEmptyRows) {
    const cells = row.map((c) => String(c ?? '').trim());
    let rawCompanyId = '';
    let idColIdx = -1;

    for (let idx = 0; idx < cells.length; idx++) {
      if (looksLikeEmployeeId(cells[idx])) {
        rawCompanyId = cells[idx].toUpperCase();
        idColIdx = idx;
        break;
      }
    }

    let workerName = '';
    for (let idx = 0; idx < cells.length; idx++) {
      if (idx === idColIdx) continue;
      const val = cells[idx];
      if (!val || isHonorificToken(val)) continue;
      if (/^\d+(?:\.\d+)?$/.test(val)) continue;
      workerName = val;
    }

    if (!workerName) continue;

    results.push({
      rawCompanyId,
      workerName,
      explicitCompany: '',
      refNoInput: 0,
      sheetNameInput: '',
      amount: 0,
      interest: 0,
      recovered: 0,
      deductedFromSalary: 0,
      directReceipts: 0,
      emi: 0,
      dateVal: '',
      slNoInput: 0,
      advanceName: 'Salary Advance',
      remarks: 'Opening balance 0 (imported)'
    });
  }

  return results;
}

export interface AuditActor {
  name: string;
  email: string;
  role: 'admin' | 'staff';
}

export async function importLedgerSpreadsheet(
  file: File,
  existingWorkers: Worker[] = [],
  existingBlocks: LedgerBlock[] = [],
  auditUser?: AuditActor
): Promise<{
  workers: Worker[];
  blocks: LedgerBlock[];
  importedRows: number;
  updatedCount: number;
  addedCount: number;
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  if (workbook.SheetNames.length === 0) {
    throw new Error('The uploaded spreadsheet contains no sheets.');
  }

  const parsedRows: ParsedSpreadsheetRow[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (sheet) {
      parsedRows.push(...parseSpreadsheetRows(sheet));
    }
  }
  if (parsedRows.length === 0) {
    throw new Error('No employee rows found in the spreadsheet.');
  }

  const mergedWorkers: Worker[] = [...existingWorkers];
  const byCompanyId = new Map<string, number>();
  const byNameCompany = new Map<string, number>();
  mergedWorkers.forEach((w, idx) => {
    const cid = formatCompanyId(w.company, w.refNo, w.companyId).toUpperCase();
    byCompanyId.set(cid, idx);
    byNameCompany.set(`${w.name.trim().toUpperCase()}__${w.company}`, idx);
  });

  let maxRefNo = mergedWorkers.reduce((m, w) => Math.max(m, w.refNo), 0);
  const importedWorkerIdsWithBlocks = new Set<string>();
  const importedBlocks: LedgerBlock[] = [];
  const updatedWorkerIds = new Set<string>();
  const addedWorkerIds = new Set<string>();

  const importNowIso = new Date().toISOString();
  const auditWorkerUpdate = auditUser
    ? {
        updatedByName: auditUser.name,
        updatedByEmail: auditUser.email,
        updatedByRole: auditUser.role,
        updatedAt: importNowIso
      }
    : {};
  const auditWorkerCreate = auditUser
    ? {
        createdByName: auditUser.name,
        createdByEmail: auditUser.email,
        createdByRole: auditUser.role,
        createdAt: importNowIso,
        ...auditWorkerUpdate
      }
    : {};
  const auditBlockFields = auditUser
    ? {
        enteredByName: auditUser.name,
        enteredByEmail: auditUser.email,
        enteredByRole: auditUser.role,
        enteredAt: importNowIso,
        updatedByName: auditUser.name,
        updatedByEmail: auditUser.email,
        updatedByRole: auditUser.role,
        updatedAt: importNowIso
      }
    : {};

  for (let i = 0; i < parsedRows.length; i++) {
    const row = parsedRows[i];
    const cleanName = row.workerName.trim().toUpperCase();
    const company = row.explicitCompany || inferCompanyFromId(row.rawCompanyId, 'SVJ');

    // Check if an existing employee matches by exact ID first (Request #1), then name+company if no ID given
    let existingIdx = row.rawCompanyId ? byCompanyId.get(row.rawCompanyId) : undefined;
    if (existingIdx === undefined && !row.rawCompanyId) {
      existingIdx = byNameCompany.get(`${cleanName}__${company}`);
    }

    let targetWorker: Worker;
    const hasRealAdvance = row.amount > 0 || row.interest > 0 || row.recovered > 0;
    if (existingIdx !== undefined) {
      const prev = mergedWorkers[existingIdx];
      const preservedId = row.rawCompanyId || prev.companyId;
      const sheetName = (row.sheetNameInput || prev.sheetName || `Sheet-01 (${company})`).replace(
        /\(JEI\)/gi,
        '(JAYAM)'
      );
      targetWorker = {
        ...prev,
        companyId: formatCompanyId(company, prev.refNo, preservedId),
        name: cleanName,
        company,
        sheetName,
        ...(hasRealAdvance && auditUser
          ? {
              ...(prev.createdByName
                ? {}
                : {
                    createdByName: auditUser.name,
                    createdByEmail: auditUser.email,
                    createdByRole: auditUser.role,
                    createdAt: importNowIso
                  }),
              ...auditWorkerUpdate
            }
          : {})
      };
      mergedWorkers[existingIdx] = targetWorker;
      byCompanyId.set(targetWorker.companyId.toUpperCase(), existingIdx);
      byNameCompany.set(`${cleanName}__${company}`, existingIdx);
      updatedWorkerIds.add(targetWorker.id);
    } else {
      maxRefNo += 1;
      const refNo = row.refNoInput > 0 ? row.refNoInput : maxRefNo;
      const companyId = formatCompanyId(company, refNo, row.rawCompanyId);
      const sheetName = (row.sheetNameInput || `Sheet-01 (${company})`).replace(
        /\(JEI\)/gi,
        '(JAYAM)'
      );
      targetWorker = {
        id: row.rawCompanyId ? `W-${companyId}` : `W-${Date.now()}-${i + 1}`,
        companyId,
        refNo,
        name: cleanName,
        company,
        sheetName,
        ...auditWorkerCreate
      };
      const newIdx = mergedWorkers.length;
      mergedWorkers.push(targetWorker);
      byCompanyId.set(companyId.toUpperCase(), newIdx);
      byNameCompany.set(`${cleanName}__${company}`, newIdx);
      addedWorkerIds.add(targetWorker.id);
    }

    if (hasRealAdvance) {
      importedWorkerIdsWithBlocks.add(targetWorker.id);
      const dateInfo = parseExcelDate(row.dateVal);
      const existingImportedCount = importedBlocks.filter(
        (b) => b.workerId === targetWorker.id
      ).length;
      importedBlocks.push({
        blockId: `BLK-IMP-${i + 1}-${Date.now()}`,
        workerId: targetWorker.id,
        companyId: targetWorker.companyId,
        workerName: targetWorker.name,
        refNo: targetWorker.refNo,
        company: targetWorker.company,
        sheetName: targetWorker.sheetName,
        slNo: row.slNoInput || existingImportedCount + 1,
        advanceName: row.advanceName,
        date: dateInfo.dateStr,
        isoDate: dateInfo.isoDate,
        monthKey: dateInfo.monthKey,
        monthLabel: dateInfo.monthLabel,
        amount: row.amount,
        interest: row.interest,
        emi: row.emi,
        installments: Math.max(1, Math.round((row.amount + row.interest) / Math.max(1, row.emi))),
        recovered: row.recovered || row.deductedFromSalary + row.directReceipts,
        deductedFromSalary: row.deductedFromSalary,
        directReceipts: row.directReceipts,
        noRecovery: false,
        remarks: row.remarks,
        ...auditBlockFields
      });
    }
  }

  // Keep existing blocks for untouched employees; replace blocks only for matched employees that brought new advance data
  const preservedBlocks = existingBlocks
    .filter((b) => !importedWorkerIdsWithBlocks.has(b.workerId))
    .map((b) => {
      const idx = mergedWorkers.findIndex((w) => w.id === b.workerId);
      if (idx === -1) return b;
      const w = mergedWorkers[idx];
      return {
        ...b,
        workerName: w.name,
        company: w.company,
        companyId: w.companyId
      };
    });

  return {
    workers: mergedWorkers,
    blocks: [...importedBlocks, ...preservedBlocks],
    importedRows: parsedRows.length,
    updatedCount: updatedWorkerIds.size,
    addedCount: addedWorkerIds.size
  };
}

function buildOpeningBalanceWorksheet(workers: Worker[]): XLSX.WorkSheet {
  const rows = workers.map((w, idx) => ({
    'Sl.No.': idx + 1,
    'Company ID': formatCompanyId(w.company, w.refNo, w.companyId),
    'Employee Name': w.name,
    Company: w.company,
    'Opening Balance': 0,
    Remarks: 'Opening Balance'
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 14 },
    { wch: 32 },
    { wch: 12 },
    { wch: 18 },
    { wch: 24 }
  ];
  if (rows.length > 0) {
    ws['!autofilter'] = { ref: `A1:F${rows.length + 1}` };
  }
  return ws;
}

export function downloadOpeningBalanceTemplate(
  workers: Worker[],
  companyFilter = 'ALL'
): string {
  const wb = XLSX.utils.book_new();
  const cleanFilter = normalizeCompanyCode(companyFilter);

  if (cleanFilter && cleanFilter !== 'ALL') {
    const subset = workers.filter((w) => normalizeCompanyCode(w.company) === cleanFilter);
    const ws = buildOpeningBalanceWorksheet(subset);
    XLSX.utils.book_append_sheet(wb, ws, cleanFilter.slice(0, 31));
    const fileName = `Opening_Balance_${cleanFilter}.xlsx`;
    XLSX.writeFile(wb, fileName);
    return fileName;
  }

  const companyOrder = ['SVJ', 'JAYAM'];
  const allCompanies = Array.from(
    new Set([
      ...companyOrder,
      ...workers.map((w) => normalizeCompanyCode(w.company)).filter(Boolean)
    ])
  );

  for (const comp of allCompanies) {
    const subset = workers.filter((w) => normalizeCompanyCode(w.company) === comp);
    if (subset.length === 0) continue;
    const ws = buildOpeningBalanceWorksheet(subset);
    XLSX.utils.book_append_sheet(wb, ws, comp.slice(0, 31));
  }

  const fileName = 'Opening_Balance_Template_SVJ_JAYAM.xlsx';
  XLSX.writeFile(wb, fileName);
  return fileName;
}

