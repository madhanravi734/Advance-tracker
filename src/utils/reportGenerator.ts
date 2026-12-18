import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { buildAvailableMonths, formatCompanyId, formatMoney } from '../data/initialDataset';
import type { LedgerBlock, ReportFormat, Worker } from '../types/ledger';
import { amountToRupeesWords } from './numberToWords';

export interface ReportOptions {
  monthKey: string; // 'ALL' or '2025-04' .. '2026-12'
  fromDate?: string; // optional YYYY-MM-DD inclusive start
  toDate?: string; // optional YYYY-MM-DD inclusive end
  company: string; // 'ALL' | 'SVJ' | 'JAYAM' | ...
  workerId?: string; // 'ALL' or specific Worker.id
  format: ReportFormat;
  workers: Worker[];
  blocks: LedgerBlock[];
}

interface WorkerReportRow {
  companyId: string;
  refNo: number;
  name: string;
  company: string;
  sheetName: string;
  advanceDates: string;
  entries: number;
  advancePaid: number;
  interest: number;
  salaryDeducted: number;
  directReceipts: number;
  recovered: number;
  balanceDue: number;
}

function pdfCurrency(num: number): string {
  return `Rs. ${formatMoney(num)}`;
}

function getMonthBounds(monthKey: string): { min: string; max: string } | null {
  const m = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    min: `${m[1]}-${m[2]}-01`,
    max: `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}`
  };
}

function formatDisplayDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export function normalizeBlockIsoDate(b: LedgerBlock): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(b.isoDate)) return b.isoDate;
  const dmy = b.date.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return b.isoDate || '';
}

function formatBlockDisplayDate(b: LedgerBlock): string {
  const iso = normalizeBlockIsoDate(b);
  return iso ? formatDisplayDate(iso) : b.date || '';
}

function formatAdvanceDatesList(blocks: LedgerBlock[]): string {
  const isoSet = new Set<string>();
  for (const b of blocks) {
    const iso = normalizeBlockIsoDate(b);
    if (iso) {
      isoSet.add(iso);
    } else if (b.date) {
      isoSet.add(b.date);
    }
  }
  if (isoSet.size === 0) return '—';
  return Array.from(isoSet)
    .sort((a, b) => a.localeCompare(b))
    .map((d) => formatDisplayDate(d))
    .join(', ');
}

function buildReportData(options: ReportOptions) {
  const { monthKey, fromDate = '', toDate = '', company, workerId = 'ALL', workers, blocks } = options;

  const selectedWorker =
    workerId && workerId !== 'ALL' ? workers.find((w) => w.id === workerId) : undefined;

  const filteredWorkers = selectedWorker
    ? [selectedWorker]
    : company === 'ALL'
      ? workers
      : workers.filter((w) => w.company === company);
  const workerIds = new Set(filteredWorkers.map((w) => w.id));

  const hasDateBounds = Boolean(fromDate || toDate);

  const filteredBlocks = blocks.filter((b) => {
    if (!workerIds.has(b.workerId)) return false;
    if (monthKey !== 'ALL' && b.monthKey !== monthKey) return false;
    if (hasDateBounds) {
      const iso = normalizeBlockIsoDate(b);
      if (!iso) return false;
      if (fromDate && iso < fromDate) return false;
      if (toDate && iso > toDate) return false;
    }
    return true;
  });

  const blocksByWorker = new Map<string, LedgerBlock[]>();
  for (const b of filteredBlocks) {
    const arr = blocksByWorker.get(b.workerId) ?? [];
    arr.push(b);
    blocksByWorker.set(b.workerId, arr);
  }

  const workerRows: WorkerReportRow[] = [];
  for (const w of filteredWorkers) {
    const wb = blocksByWorker.get(w.id) ?? [];
    if ((monthKey !== 'ALL' || hasDateBounds) && !selectedWorker && wb.length === 0) continue;

    const advancePaid = wb.reduce((s, b) => s + b.amount, 0);
    const interest = wb.reduce((s, b) => s + b.interest, 0);
    const salaryDeducted = wb.reduce((s, b) => s + b.deductedFromSalary, 0);
    const directReceipts = wb.reduce((s, b) => s + b.directReceipts, 0);
    const recovered = wb.reduce((s, b) => s + b.recovered, 0);
    const balanceDue = Math.max(0, advancePaid + interest - recovered);

    workerRows.push({
      companyId: formatCompanyId(w.company, w.refNo, w.companyId),
      refNo: w.refNo,
      name: w.name,
      company: w.company,
      sheetName: w.sheetName,
      advanceDates: formatAdvanceDatesList(wb),
      entries: wb.length,
      advancePaid,
      interest,
      salaryDeducted,
      directReceipts,
      recovered,
      balanceDue
    });
  }

  const companyNames = Array.from(new Set(filteredWorkers.map((w) => w.company)));
  const companyRows = companyNames.map((comp) => {
    const rows = workerRows.filter((r) => r.company === comp);
    const compBlocks = filteredBlocks.filter((b) => b.company === comp);
    const advancePaid = rows.reduce((s, r) => s + r.advancePaid, 0);
    const interest = rows.reduce((s, r) => s + r.interest, 0);
    const recovered = rows.reduce((s, r) => s + r.recovered, 0);
    const balanceDue = rows.reduce((s, r) => s + r.balanceDue, 0);
    const totalPayable = advancePaid + interest;
    const recoveryPct = totalPayable > 0 ? ((recovered / totalPayable) * 100).toFixed(1) : '100.0';
    return {
      company: comp,
      workers: rows.length,
      entries: rows.reduce((s, r) => s + r.entries, 0),
      advanceDates: formatAdvanceDatesList(compBlocks),
      advancePaid,
      interest,
      recovered,
      balanceDue,
      recoveryPct
    };
  });

  const totals = {
    workers: workerRows.length,
    entries: filteredBlocks.length,
    advanceDates: formatAdvanceDatesList(filteredBlocks),
    advancePaid: workerRows.reduce((s, r) => s + r.advancePaid, 0),
    interest: workerRows.reduce((s, r) => s + r.interest, 0),
    salaryDeducted: workerRows.reduce((s, r) => s + r.salaryDeducted, 0),
    directReceipts: workerRows.reduce((s, r) => s + r.directReceipts, 0),
    recovered: workerRows.reduce((s, r) => s + r.recovered, 0),
    balanceDue: workerRows.reduce((s, r) => s + r.balanceDue, 0)
  };

  const allMonths = buildAvailableMonths(blocks);
  const monthObj = allMonths.find((m) => m.key === monthKey);
  const bounds = monthKey !== 'ALL' ? getMonthBounds(monthKey) : null;
  const isCustomDayRange = Boolean(
    hasDateBounds &&
      (!bounds || (fromDate && fromDate !== bounds.min) || (toDate && toDate !== bounds.max))
  );

  let periodLabel = monthKey === 'ALL' ? 'All Months' : `${monthObj?.label ?? monthKey} Month-End`;
  if (isCustomDayRange) {
    const fromTxt = fromDate ? formatDisplayDate(fromDate) : 'Start';
    const toTxt = toDate ? formatDisplayDate(toDate) : 'End';
    const rangeTxt = fromDate && toDate && fromDate === toDate ? fromTxt : `${fromTxt} to ${toTxt}`;
    periodLabel =
      monthKey === 'ALL' ? rangeTxt : `${monthObj?.label ?? monthKey} (${rangeTxt})`;
  }

  const scopeLabel = selectedWorker
    ? `${selectedWorker.name} (${formatCompanyId(selectedWorker.company, selectedWorker.refNo, selectedWorker.companyId)})`
    : company;
  const safeNameSlug = selectedWorker
    ? `${formatCompanyId(selectedWorker.company, selectedWorker.refNo, selectedWorker.companyId)}_${selectedWorker.name.replace(/[^a-zA-Z0-9]+/g, '_')}`
    : company;
  const periodSlug = isCustomDayRange
    ? `${fromDate || 'start'}_to_${toDate || 'end'}`
    : monthKey === 'ALL'
      ? 'All_Months'
      : monthKey;
  const fileSlug = `Advance_Tracker_${safeNameSlug}_${periodSlug}`;

  return {
    periodLabel,
    isCustomDayRange,
    scopeLabel,
    selectedWorker,
    fileSlug,
    filteredBlocks,
    workerRows,
    companyRows,
    totals
  };
}

export function exportExcelReport(options: ReportOptions): string {
  const data = buildReportData(options);
  const wb = XLSX.utils.book_new();

  // Sheet 1: Company Summary
  const summarySheetRows = [
    [
      data.isCustomDayRange
        ? 'ADVANCE TRACKER — DATE-RANGE SUMMARY REPORT'
        : 'ADVANCE TRACKER — MONTH-END SUMMARY REPORT'
    ],
    ['Period', data.periodLabel, 'Scope', data.scopeLabel, 'Generated', new Date().toLocaleDateString('en-IN')],
    [],
    ['Company', 'Employees', 'Ledger Entries', 'Advance Date(s)', 'Advance Paid', 'Interest', 'Total Recovered', 'Balance Due', 'Recovery %'],
    ...data.companyRows.map((c) => [
      c.company,
      c.workers,
      c.entries,
      c.advanceDates,
      c.advancePaid,
      c.interest,
      c.recovered,
      c.balanceDue,
      `${c.recoveryPct}%`
    ]),
    [
      'TOTAL',
      data.totals.workers,
      data.totals.entries,
      data.totals.advanceDates,
      data.totals.advancePaid,
      data.totals.interest,
      data.totals.recovered,
      data.totals.balanceDue,
      data.totals.advancePaid + data.totals.interest > 0
        ? `${((data.totals.recovered / (data.totals.advancePaid + data.totals.interest)) * 100).toFixed(1)}%`
        : '100.0%'
    ]
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summarySheetRows);
  wsSummary['!cols'] = [
    { wch: 16 }, { wch: 12 }, { wch: 15 }, { wch: 28 }, { wch: 16 }, { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 14 }
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  // Sheet 2: Employee Balances
  const workerSheetRows = [
    ['Company ID', 'Ref No', 'Employee Name', 'Company', 'Advance Date(s)', 'Sheet', 'Entries', 'Advance Paid', 'Interest', 'Salary Deducted', 'Direct Receipts', 'Total Recovered', 'Balance Due'],
    ...data.workerRows.map((w) => [
      w.companyId,
      w.refNo,
      w.name,
      w.company,
      w.advanceDates,
      w.sheetName,
      w.entries,
      w.advancePaid,
      w.interest,
      w.salaryDeducted,
      w.directReceipts,
      w.recovered,
      w.balanceDue
    ])
  ];
  const wsWorkers = XLSX.utils.aoa_to_sheet(workerSheetRows);
  wsWorkers['!cols'] = [
    { wch: 13 }, { wch: 8 }, { wch: 24 }, { wch: 10 }, { wch: 24 }, { wch: 18 }, { wch: 10 }, { wch: 14 }, { wch: 12 }, { wch: 16 }, { wch: 15 }, { wch: 16 }, { wch: 14 }
  ];
  XLSX.utils.book_append_sheet(wb, wsWorkers, 'Employee Balances');

  // Sheet 3: Detailed Transactions
  const ledgerSheetRows = [
    ['Sl No', 'Company ID', 'Ref No', 'Employee Name', 'Company', 'Advance Name', 'Advance Date', 'Month', 'Amount Paid', 'Interest', 'Monthly Deduction', 'Salary Deducted', 'Direct Receipts', 'Recovered', 'Balance Due', 'Remarks'],
    ...data.filteredBlocks.map((b, i) => [
      i + 1,
      formatCompanyId(b.company, b.refNo, b.companyId),
      b.refNo,
      b.workerName,
      b.company,
      b.advanceName,
      formatBlockDisplayDate(b),
      b.monthLabel,
      b.amount,
      b.interest,
      b.emi,
      b.deductedFromSalary,
      b.directReceipts,
      b.recovered,
      Math.max(0, b.amount + b.interest - b.recovered),
      b.remarks
    ])
  ];
  const wsLedger = XLSX.utils.aoa_to_sheet(ledgerSheetRows);
  wsLedger['!cols'] = [
    { wch: 7 }, { wch: 13 }, { wch: 8 }, { wch: 22 }, { wch: 10 }, { wch: 22 }, { wch: 14 }, { wch: 11 }, { wch: 13 }, { wch: 10 }, { wch: 16 }, { wch: 15 }, { wch: 15 }, { wch: 13 }, { wch: 13 }, { wch: 28 }
  ];
  XLSX.utils.book_append_sheet(wb, wsLedger, 'Transactions');

  // Sheet 4: Monthly Breakdown
  const allMonths = buildAvailableMonths(options.blocks);
  const hasDateBounds = Boolean(options.fromDate || options.toDate);
  const monthlyRows = [
    ['Month', 'Entries', 'Advance Date(s)', 'Advance Paid', 'Interest', 'EMI Scheduled', 'Recovered', 'Net Variance'],
    ...allMonths.map((m) => {
      const mb = options.blocks.filter((b) => {
        if (b.monthKey !== m.key) return false;
        if (
          data.selectedWorker
            ? b.workerId !== data.selectedWorker.id
            : options.company !== 'ALL' && b.company !== options.company
        ) {
          return false;
        }
        if (hasDateBounds) {
          const iso = normalizeBlockIsoDate(b);
          if (!iso) return false;
          if (options.fromDate && iso < options.fromDate) return false;
          if (options.toDate && iso > options.toDate) return false;
        }
        return true;
      });
      const paid = mb.reduce((s, b) => s + b.amount, 0);
      const interest = mb.reduce((s, b) => s + b.interest, 0);
      const emi = mb.reduce((s, b) => s + b.emi, 0);
      const rec = mb.reduce((s, b) => s + b.recovered, 0);
      return [m.label, mb.length, formatAdvanceDatesList(mb), paid, interest, emi, rec, paid + interest - rec];
    })
  ];
  const wsMonthly = XLSX.utils.aoa_to_sheet(monthlyRows);
  wsMonthly['!cols'] = [{ wch: 14 }, { wch: 10 }, { wch: 28 }, { wch: 15 }, { wch: 12 }, { wch: 15 }, { wch: 15 }, { wch: 15 }];
  XLSX.utils.book_append_sheet(wb, wsMonthly, 'Monthly Summary');

  const fileName = `${data.fileSlug}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

export function exportPdfReport(options: ReportOptions): string {
  const data = buildReportData(options);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

  // Clean Header
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 58, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text(
    data.isCustomDayRange
      ? 'Advance Tracker — Date-Range Statement'
      : 'Advance Tracker — Month-End Statement',
    32,
    26
  );

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Period: ${data.periodLabel}   |   Scope: ${data.scopeLabel}   |   Workers: ${data.totals.workers}   |   Generated: ${new Date().toLocaleDateString('en-IN')}`,
    32,
    44
  );

  // Company Summary Table
  autoTable(doc, {
    startY: 74,
    margin: { left: 32, right: 32 },
    head: [['Company', 'Employees', 'Entries', 'Advance Paid', 'Interest', 'Total Recovered', 'Balance Due', 'Recovery %']],
    body: [
      ...data.companyRows.map((c) => [
        c.company,
        String(c.workers),
        String(c.entries),
        pdfCurrency(c.advancePaid),
        pdfCurrency(c.interest),
        pdfCurrency(c.recovered),
        pdfCurrency(c.balanceDue),
        `${c.recoveryPct}%`
      ]),
      [
        'TOTAL',
        String(data.totals.workers),
        String(data.totals.entries),
        pdfCurrency(data.totals.advancePaid),
        pdfCurrency(data.totals.interest),
        pdfCurrency(data.totals.recovered),
        pdfCurrency(data.totals.balanceDue),
        data.totals.advancePaid + data.totals.interest > 0
          ? `${((data.totals.recovered / (data.totals.advancePaid + data.totals.interest)) * 100).toFixed(1)}%`
          : '100.0%'
      ]
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 8.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8.5, textColor: [15, 23, 42] },
    columnStyles: {
      1: { halign: 'center' },
      2: { halign: 'center' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
      7: { halign: 'center' }
    },
    didParseCell: (hookData) => {
      if (hookData.row.index === data.companyRows.length && hookData.section === 'body') {
        hookData.cell.styles.fillColor = [241, 245, 249];
        hookData.cell.styles.fontStyle = 'bold';
      }
    }
  });

  const afterSummaryY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 180;

  // Employee-Wise Ledger Table
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Employee-Wise Advance & Recovery Breakdown', 32, afterSummaryY + 22);

  autoTable(doc, {
    startY: afterSummaryY + 30,
    margin: { left: 32, right: 32 },
    head: [['Company ID', 'Employee Name', 'Company', 'Advance Date(s)', 'Entries', 'Advance Paid', 'Interest', 'Salary Ded.', 'Direct Rec.', 'Total Rec.', 'Balance Due']],
    body: data.workerRows.map((w) => [
      w.companyId,
      w.name,
      w.company,
      w.advanceDates,
      String(w.entries),
      pdfCurrency(w.advancePaid),
      pdfCurrency(w.interest),
      pdfCurrency(w.salaryDeducted),
      pdfCurrency(w.directReceipts),
      pdfCurrency(w.recovered),
      pdfCurrency(w.balanceDue)
    ]),
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 7.8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.5, textColor: [15, 23, 42] },
    columnStyles: {
      0: { halign: 'left', cellWidth: 58, fontStyle: 'bold' },
      2: { halign: 'center', cellWidth: 44 },
      3: { halign: 'left', cellWidth: 74 },
      4: { halign: 'center', cellWidth: 36 },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right' },
      10: { halign: 'right', fontStyle: 'bold' }
    }
  });

  // Transaction-level breakdown (Company ID, Employee Name, Advance Amount)
  doc.addPage();
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Advance Transactions — Employee Company ID, Name & Amount', 32, 34);

  autoTable(doc, {
    startY: 44,
    margin: { left: 32, right: 32 },
    head: [['Sl No', 'Company ID', 'Employee Name', 'Company', 'Advance Name', 'Date', 'Amount Paid', 'Monthly Ded.', 'Salary Ded.', 'Balance Due']],
    body: data.filteredBlocks.map((b, i) => [
      String(i + 1),
      formatCompanyId(b.company, b.refNo, b.companyId),
      b.workerName,
      b.company,
      b.advanceName,
      b.date,
      pdfCurrency(b.amount),
      b.emi > 0 ? pdfCurrency(b.emi) : 'Admin Pending',
      pdfCurrency(b.deductedFromSalary),
      pdfCurrency(Math.max(0, b.amount + b.interest - b.recovered))
    ]),
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8, fontStyle: 'bold' },
    bodyStyles: { fontSize: 7.5, textColor: [15, 23, 42] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 32 },
      1: { halign: 'left', cellWidth: 62, fontStyle: 'bold' },
      3: { halign: 'center', cellWidth: 46 },
      5: { halign: 'center', cellWidth: 56 },
      6: { halign: 'right', fontStyle: 'bold' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right', fontStyle: 'bold' }
    }
  });

  // Page numbers
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Advance Tracker • ${data.periodLabel} • Page ${i} of ${pageCount}`,
      32,
      doc.internal.pageSize.getHeight() - 18
    );
  }

  const fileName = `${data.fileSlug}.pdf`;
  doc.save(fileName);
  return fileName;
}

export function exportReportVouchersPdf(
  options: Omit<ReportOptions, 'format'>
): { fileName: string; count: number } | null {
  const data = buildReportData({ ...options, format: 'PDF' });
  if (data.filteredBlocks.length === 0) {
    return null;
  }

  const workerById = new Map(options.workers.map((w) => [w.id, w]));

  // Pre-build chronological block list per worker across ALL history so Previous vs Present totals match single voucher
  const allBlocksByWorker = new Map<string, LedgerBlock[]>();
  for (const b of options.blocks) {
    const arr = allBlocksByWorker.get(b.workerId) ?? [];
    arr.push(b);
    allBlocksByWorker.set(b.workerId, arr);
  }
  for (const [wid, arr] of allBlocksByWorker.entries()) {
    arr.sort((a, b) => {
      if (a.slNo !== b.slNo) return a.slNo - b.slNo;
      return a.isoDate.localeCompare(b.isoDate);
    });
    allBlocksByWorker.set(wid, arr);
  }

  // Order vouchers in the PDF neatly by worker refNo, then voucher slNo
  const sortedBlocks = [...data.filteredBlocks].sort((a, b) => {
    const wa = workerById.get(a.workerId);
    const wb = workerById.get(b.workerId);
    const refDiff = (wa?.refNo ?? a.refNo) - (wb?.refNo ?? b.refNo);
    if (refDiff !== 0) return refDiff;
    if (a.slNo !== b.slNo) return a.slNo - b.slNo;
    return a.isoDate.localeCompare(b.isoDate);
  });

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const outerLeft = 30;
  const outerW = pageW - outerLeft * 2;
  const left = 42;
  const width = pageW - left * 2;
  const midX = left + width * 0.55;
  const beingSplitX = left + width * 0.65;
  const col1 = left + width * 0.34;
  const col2 = left + width * 0.68;

  sortedBlocks.forEach((block, idx) => {
    const slot = idx % 2;
    if (idx > 0 && slot === 0) {
      doc.addPage();
    }

    // Draw subtle center cut guide between top & bottom vouchers when page has 2 vouchers
    if (slot === 0 && idx + 1 < sortedBlocks.length) {
      doc.setDrawColor(175);
      doc.setLineWidth(0.6);
      doc.setLineDashPattern([4, 4], 0);
      doc.line(20, 421, pageW - 20, 421);
      doc.setLineDashPattern([], 0);
      doc.setDrawColor(0);
    }

    const boxTop = slot === 0 ? 28 : 440;
    const worker = workerById.get(block.workerId);
    const companyId = formatCompanyId(
      worker?.company ?? block.company,
      worker?.refNo ?? block.refNo,
      worker?.companyId ?? block.companyId
    );
    const workerName = worker?.name ?? block.workerName;
    const workerCompany = worker?.company ?? block.company;

    const workerHistory = allBlocksByWorker.get(block.workerId) ?? [block];
    const activeIdx = workerHistory.findIndex((b) => b.blockId === block.blockId);
    const previousBlocks = activeIdx > 0 ? workerHistory.slice(0, activeIdx) : [];

    const prevAdvanceTotal = previousBlocks.reduce((s, b) => s + b.amount, 0);
    const prevInterestTotal = previousBlocks.reduce((s, b) => s + b.interest, 0);
    const prevRecovered = previousBlocks.reduce((s, b) => s + b.recovered, 0);
    const prevBalanceDue = Math.max(0, prevAdvanceTotal + prevInterestTotal - prevRecovered);

    const presentAmount = block.amount;
    const presentPayable = block.amount + block.interest;
    const presentBalanceDue = Math.max(0, presentPayable - block.recovered);
    const combinedTotalAdvance = prevAdvanceTotal + presentAmount;
    const combinedBalanceDue = prevBalanceDue + presentBalanceDue;

    const refCode = `VCH-${companyId}-${String(block.slNo).padStart(2, '0')}`;
    const amountWords = amountToRupeesWords(presentAmount);
    const advanceBadge =
      previousBlocks.length > 0 ? `Advance #${previousBlocks.length + 1}` : 'First Advance Voucher';

    // Title & Ref row
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('Advance Voucher', pageW / 2, boxTop + 21, { align: 'center' });

    doc.setFontSize(9.5);
    doc.text(`Ref No: ${refCode}`, left, boxTop + 39);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(advanceBadge, left + width, boxTop + 39, { align: 'right' });

    let y = boxTop + 47;
    doc.setDrawColor(0);
    doc.setLineWidth(0.75);

    // Row 1: Amount | Date
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.rect(left, y, width, 19);
    doc.line(midX, y, midX, y + 19);
    doc.text(`Amount: Rs. ${formatMoney(presentAmount)}`, left + 5, y + 13);
    doc.text(`Date: ${formatBlockDisplayDate(block)}`, midX + 5, y + 13);
    y += 19;

    // Row 2: Method of Payment
    doc.rect(left, y, width, 17);
    doc.text('Method of Payment', left + width / 2, y + 12, { align: 'center' });
    y += 17;

    // Row 3: Cash | Check#
    doc.setFont('helvetica', 'normal');
    doc.rect(left, y, width, 19);
    doc.line(midX, y, midX, y + 19);
    doc.text(`Cash: Rs. ${formatMoney(presentAmount)}`, left + 5, y + 13);
    doc.text('Check#: —', midX + 5, y + 13);
    y += 19;

    // Row 4: To
    doc.rect(left, y, width, 19);
    doc.setFont('helvetica', 'bold');
    doc.text(`To: ${workerName} (${companyId} • ${workerCompany})`, left + 5, y + 13);
    y += 19;

    // Row 5: The Sum of
    doc.rect(left, y, width, 20);
    doc.setFont('helvetica', 'normal');
    const wordsLines = doc.splitTextToSize(`The Sum of: ${amountWords}`, width - 10);
    doc.text(wordsLines[0] || '', left + 5, y + 13.5);
    y += 20;

    // Row 6: Being | Payee
    const beingH = 104;
    doc.rect(left, y, width, beingH);
    doc.line(beingSplitX, y, beingSplitX, y + beingH);

    doc.setFont('helvetica', 'bold');
    doc.text('Being:', left + 5, y + 13);
    doc.setFont('helvetica', 'normal');
    const desc = `${block.advanceName.toUpperCase()} (${block.monthLabel})${
      block.remarks ? ` — ${block.remarks}` : ''
    }`;
    const beingTextX = left + 38;
    const descLines = doc.splitTextToSize(desc, beingSplitX - beingTextX - 6);
    doc.text(descLines.slice(0, 2), beingTextX, y + 13);

    if (previousBlocks.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.text('Previous vs Present Advance Summary:', left + 5, y + 43);
      doc.setFont('helvetica', 'normal');
      doc.text(
        `• Previous Advance(s) (${previousBlocks.length}): Rs. ${formatMoney(
          prevAdvanceTotal
        )}  (Prev Due: Rs. ${formatMoney(prevBalanceDue)})`,
        left + 9,
        y + 57
      );
      doc.text(
        `• Present Advance (This Voucher): Rs. ${formatMoney(presentAmount)}`,
        left + 9,
        y + 71
      );
      doc.setFont('helvetica', 'bold');
      doc.text(
        `• Combined Total: Rs. ${formatMoney(
          combinedTotalAdvance
        )}  |  Net Due: Rs. ${formatMoney(combinedBalanceDue)}`,
        left + 9,
        y + 86
      );
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.text('Voucher Status: First Advance Issued for Employee', left + 5, y + 45);
      doc.setFont('helvetica', 'normal');
      doc.text(
        `Present Advance: Rs. ${formatMoney(presentAmount)}  |  Balance Due: Rs. ${formatMoney(
          presentBalanceDue
        )}`,
        left + 5,
        y + 60
      );
    }

    // Payee column
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text('Payee:', beingSplitX + 5, y + 13);
    doc.setFont('helvetica', 'normal');
    const payeeLines = doc.splitTextToSize(
      `${workerName}\nID: ${companyId}\nUnit: ${workerCompany}`,
      left + width - beingSplitX - 10
    );
    doc.text(payeeLines, beingSplitX + 5, y + 27);
    y += beingH;

    // Row 7: Approved By | Verified By | Signature (Approved & Verified blank)
    const sigH = 60;
    doc.rect(left, y, width, sigH);
    doc.line(col1, y, col1, y + sigH);
    doc.line(col2, y, col2, y + sigH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('Approved By:', left + 5, y + 13);
    doc.text('Verified By:', col1 + 5, y + 13);
    doc.text('Signature:', col2 + 5, y + 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('Employee / Receiver Signature', col2 + 5, y + sigH - 7);
    y += sigH;

    // Outer voucher box border
    doc.setLineWidth(1);
    doc.rect(outerLeft, boxTop, outerW, y - boxTop + 12);
  });

  const fileName = `${data.fileSlug.replace(/^Advance_Tracker_/, 'Advance_Vouchers_')}.pdf`;
  doc.save(fileName);
  return { fileName, count: sortedBlocks.length };
}

export function generateMonthEndReport(options: ReportOptions): string[] {
  const files: string[] = [];
  if (options.format === 'EXCEL' || options.format === 'BOTH') {
    files.push(exportExcelReport(options));
  }
  if (options.format === 'PDF' || options.format === 'BOTH') {
    files.push(exportPdfReport(options));
  }
  return files;
}
