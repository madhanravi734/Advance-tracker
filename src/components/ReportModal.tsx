import React, { useEffect, useMemo, useState } from 'react';
import {
  buildAvailableMonths,
  formatCompanyId,
  formatMoney,
  getSystemMonthInfo
} from '../data/initialDataset';
import type { LedgerBlock, ReportFormat, Worker } from '../types/ledger';
import {
  exportReportVouchersPdf,
  generateMonthEndReport,
  normalizeBlockIsoDate
} from '../utils/reportGenerator';

function getMonthDateBounds(monthKey: string): { min: string; max: string } | null {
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

function formatShortDisplayDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

interface ReportModalProps {
  isOpen: boolean;
  workers: Worker[];
  blocks: LedgerBlock[];
  companies: string[];
  initialCompany: string;
  activeWorkerId?: string;
  onClose: () => void;
  onSelectWorker: (workerId: string) => void;
  onGenerated: (files: string[], format: ReportFormat) => void;
  onVouchersGenerated?: (fileName: string, count: number) => void;
}

export const ReportModal: React.FC<ReportModalProps> = ({
  isOpen,
  workers,
  blocks,
  companies,
  initialCompany,
  activeWorkerId,
  onClose,
  onSelectWorker,
  onGenerated,
  onVouchersGenerated
}) => {
  const availableMonths = useMemo(() => buildAvailableMonths(blocks), [blocks]);
  const initialMonthKey = useMemo(() => getSystemMonthInfo().monthKey, []);
  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonthKey);
  const [fromDate, setFromDate] = useState<string>(() => getMonthDateBounds(initialMonthKey)?.min ?? '');
  const [toDate, setToDate] = useState<string>(() => getMonthDateBounds(initialMonthKey)?.max ?? '');
  const [selectedCompany, setSelectedCompany] = useState<string>(initialCompany || 'ALL');
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>('ALL');
  const [format, setFormat] = useState<ReportFormat>('BOTH');
  const [voucherNotice, setVoucherNotice] = useState<string>('');

  const monthBounds = useMemo(() => getMonthDateBounds(selectedMonth), [selectedMonth]);

  const handleMonthChange = (nextMonth: string) => {
    setSelectedMonth(nextMonth);
    setVoucherNotice('');
    const bounds = getMonthDateBounds(nextMonth);
    if (bounds) {
      setFromDate(bounds.min);
      setToDate(bounds.max);
    } else {
      setFromDate('');
      setToDate('');
    }
  };

  useEffect(() => {
    if (isOpen) {
      setSelectedCompany(initialCompany || 'ALL');
      setVoucherNotice('');
    }
  }, [isOpen, initialCompany]);

  const companyWorkers = useMemo(() => {
    const list =
      selectedCompany === 'ALL'
        ? workers
        : workers.filter((w) => w.company === selectedCompany);
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [workers, selectedCompany]);

  const selectedWorkerObj = useMemo(
    () => (selectedWorkerId !== 'ALL' ? workers.find((w) => w.id === selectedWorkerId) : undefined),
    [workers, selectedWorkerId]
  );

  const activeWorkerObj = useMemo(
    () => (activeWorkerId ? workers.find((w) => w.id === activeWorkerId) : undefined),
    [workers, activeWorkerId]
  );

  const preview = useMemo(() => {
    const scopeWorkers = selectedWorkerObj
      ? [selectedWorkerObj]
      : selectedCompany === 'ALL'
        ? workers
        : workers.filter((w) => w.company === selectedCompany);
    const workerIds = new Set(scopeWorkers.map((w) => w.id));

    const hasDateBounds = Boolean(fromDate || toDate);
    const scopeBlocks = blocks.filter((b) => {
      if (!workerIds.has(b.workerId)) return false;
      if (selectedMonth !== 'ALL' && b.monthKey !== selectedMonth) return false;
      if (hasDateBounds) {
        const iso = normalizeBlockIsoDate(b);
        if (!iso) return false;
        if (fromDate && iso < fromDate) return false;
        if (toDate && iso > toDate) return false;
      }
      return true;
    });

    const compList = Array.from(new Set(scopeWorkers.map((w) => w.company)));
    const companySummary = compList.map((comp) => {
      const cw = scopeWorkers.filter((w) => w.company === comp);
      const cb = scopeBlocks.filter((b) => b.company === comp);
      const paid = cb.reduce((s, b) => s + b.amount + b.interest, 0);
      const rec = cb.reduce((s, b) => s + b.recovered, 0);
      const due = Math.max(0, paid - rec);
      const pct = paid > 0 ? ((rec / paid) * 100).toFixed(1) : '100.0';
      return { company: comp, workers: cw.length, entries: cb.length, paid, rec, due, pct };
    });

    const totalPaid = companySummary.reduce((s, c) => s + c.paid, 0);
    const totalRec = companySummary.reduce((s, c) => s + c.rec, 0);
    const totalDue = Math.max(0, totalPaid - totalRec);

    const byWorker = new Map<string, { paid: number; rec: number; count: number }>();
    for (const b of scopeBlocks) {
      const cur = byWorker.get(b.workerId) ?? { paid: 0, rec: 0, count: 0 };
      cur.paid += b.amount + b.interest;
      cur.rec += b.recovered;
      cur.count += 1;
      byWorker.set(b.workerId, cur);
    }

    const topOutstanding = scopeWorkers
      .map((w) => {
        const st = byWorker.get(w.id) ?? { paid: 0, rec: 0, count: 0 };
        const due = Math.max(0, st.paid - st.rec);
        return { ...w, ...st, due };
      })
      .filter((w) => (selectedWorkerObj ? w.count > 0 || w.due >= 0 : w.due > 0))
      .sort((a, b) => b.due - a.due)
      .slice(0, 15);

    return {
      companySummary,
      scopeBlocks,
      totalWorkers: scopeWorkers.length,
      totalEntries: scopeBlocks.length,
      totalPaid,
      totalRec,
      totalDue,
      topOutstanding
    };
  }, [workers, blocks, selectedCompany, selectedMonth, fromDate, toDate, selectedWorkerObj]);

  if (!isOpen) return null;

  const isCustomDayRange = Boolean(
    (fromDate || toDate) &&
      (!monthBounds || (fromDate && fromDate !== monthBounds.min) || (toDate && toDate !== monthBounds.max))
  );

  const handleGenerate = () => {
    const files = generateMonthEndReport({
      monthKey: selectedMonth,
      fromDate,
      toDate,
      company: selectedCompany,
      workerId: selectedWorkerId,
      format,
      workers,
      blocks
    });
    onGenerated(files, format);
    onClose();
  };

  const handleDownloadVouchers = () => {
    const res = exportReportVouchersPdf({
      monthKey: selectedMonth,
      fromDate,
      toDate,
      company: selectedCompany,
      workerId: selectedWorkerId,
      workers,
      blocks
    });
    if (!res) {
      setVoucherNotice('No advance entries found in this filter to generate vouchers.');
      return;
    }
    setVoucherNotice(
      `Downloaded ${res.count} Advance Voucher${res.count === 1 ? '' : 's'} PDF (2 per page).`
    );
    onVouchersGenerated?.(res.fileName, res.count);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div className="bevel-out w-full max-w-4xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="saral-titlebar">
          <span>
            Generate Advance Report (
            {selectedWorkerObj
              ? `${selectedWorkerObj.name} • ${formatCompanyId(selectedWorkerObj.company, selectedWorkerObj.refNo, selectedWorkerObj.companyId)}`
              : selectedCompany === 'ALL'
                ? 'All Companies'
                : selectedCompany}
            )
          </span>
          <button
            type="button"
            onClick={onClose}
            className="win-mini-btn text-black w-5 h-4"
          >
            ✕
          </button>
        </div>

        <div className="p-3 space-y-3 bg-[#d4d0c8]">
          {/* Selection Controls */}
          <fieldset className="saral-group space-y-2">
            <legend>Report Period, Company / Employee Filter &amp; Output Format</legend>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
              <div className="md:col-span-3">
                <label className="block text-[11px] font-bold mb-0.5">Month-End Period:</label>
                <select
                  value={selectedMonth}
                  onChange={(e) => handleMonthChange(e.target.value)}
                  className="win-select w-full"
                >
                  <option value="ALL">All Months</option>
                  {availableMonths.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label} (Month-End)
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold mb-0.5">Company:</label>
                <select
                  value={selectedCompany}
                  onChange={(e) => {
                    const nextComp = e.target.value;
                    setSelectedCompany(nextComp);
                    if (
                      nextComp !== 'ALL' &&
                      selectedWorkerObj &&
                      selectedWorkerObj.company !== nextComp
                    ) {
                      setSelectedWorkerId('ALL');
                    }
                  }}
                  className="win-select w-full"
                >
                  <option value="ALL">ALL ({workers.length})</option>
                  {companies.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4">
                <div className="flex items-center justify-between mb-0.5">
                  <label className="block text-[11px] font-bold">Employee Name:</label>
                  {activeWorkerObj && selectedWorkerId !== activeWorkerObj.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedWorkerId(activeWorkerObj.id);
                        setSelectedCompany(activeWorkerObj.company);
                      }}
                      className="text-[10px] font-bold text-[#0a246a] underline cursor-pointer"
                    >
                      Select Current ({activeWorkerObj.name})
                    </button>
                  )}
                </div>
                <select
                  value={selectedWorkerId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedWorkerId(nextId);
                    if (nextId !== 'ALL') {
                      const picked = workers.find((w) => w.id === nextId);
                      if (picked && selectedCompany !== 'ALL' && picked.company !== selectedCompany) {
                        setSelectedCompany(picked.company);
                      }
                    }
                  }}
                  className="win-select w-full"
                >
                  <option value="ALL">
                    ALL Employees ({companyWorkers.length})
                  </option>
                  {companyWorkers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({formatCompanyId(w.company, w.refNo, w.companyId)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] font-bold mb-1">Export Format:</label>
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() => setFormat('EXCEL')}
                    className={`glossy-cyan-btn text-[11px] py-1 px-1 ${
                      format === 'EXCEL' ? 'active-mode' : ''
                    }`}
                  >
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat('PDF')}
                    className={`glossy-cyan-btn text-[11px] py-1 px-1 ${
                      format === 'PDF' ? 'active-mode' : ''
                    }`}
                  >
                    PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat('BOTH')}
                    className={`glossy-cyan-btn text-[11px] py-1 px-1 ${
                      format === 'BOTH' ? 'active-mode' : ''
                    }`}
                  >
                    Both
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end pt-0.5">
              <div className="md:col-span-3">
                <label className="block text-[11px] font-bold mb-0.5">From Day / Date:</label>
                <input
                  type="date"
                  value={fromDate}
                  min={monthBounds?.min}
                  max={toDate || monthBounds?.max}
                  onChange={(e) => {
                    let next = e.target.value;
                    if (monthBounds) {
                      if (next && next < monthBounds.min) next = monthBounds.min;
                      if (next && next > monthBounds.max) next = monthBounds.max;
                    }
                    setFromDate(next);
                    if (next && toDate && next > toDate) {
                      setToDate(next);
                    }
                  }}
                  className="win-input w-full"
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] font-bold mb-0.5">To Day / Date:</label>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate || monthBounds?.min}
                  max={monthBounds?.max}
                  onChange={(e) => {
                    let next = e.target.value;
                    if (monthBounds) {
                      if (next && next < monthBounds.min) next = monthBounds.min;
                      if (next && next > monthBounds.max) next = monthBounds.max;
                    }
                    setToDate(next);
                    if (next && fromDate && next < fromDate) {
                      setFromDate(next);
                    }
                  }}
                  className="win-input w-full"
                />
              </div>

              <div className="md:col-span-6 flex flex-wrap items-center justify-between gap-2 pb-1 text-[11px]">
                <span className="font-semibold text-[#0a246a]">
                  Period:{' '}
                  {fromDate || toDate
                    ? `${fromDate ? formatShortDisplayDate(fromDate) : 'Start'} to ${toDate ? formatShortDisplayDate(toDate) : 'End'}`
                    : 'All Dates'}
                  {monthBounds && !isCustomDayRange ? ' (Full Month)' : ''}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const todayIso = getSystemMonthInfo().isoDate;
                      const todayMonth = todayIso.slice(0, 7);
                      setSelectedMonth(todayMonth);
                      setFromDate(todayIso);
                      setToDate(todayIso);
                    }}
                    className="win-mini-btn px-2 text-[10px] font-bold"
                  >
                    Today Only
                  </button>
                  {monthBounds && isCustomDayRange && (
                    <button
                      type="button"
                      onClick={() => {
                        setFromDate(monthBounds.min);
                        setToDate(monthBounds.max);
                      }}
                      className="win-mini-btn px-2 text-[10px] font-bold text-[#0a246a]"
                    >
                      Full Month
                    </button>
                  )}
                  {!monthBounds && (fromDate || toDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFromDate('');
                        setToDate('');
                      }}
                      className="win-mini-btn px-2 text-[10px] font-bold"
                    >
                      Clear Dates
                    </button>
                  )}
                </div>
              </div>
            </div>
          </fieldset>

          {/* Company / Employee Scope Totals Table */}
          <fieldset className="saral-group">
            <legend>
              {selectedWorkerObj
                ? `Selected Employee Totals — ${selectedWorkerObj.name} (${preview.totalEntries} Blocks)`
                : `Company-Wise Ledger Totals (${preview.totalEntries} Blocks)`}
            </legend>
            <div className="bevel-in bg-white overflow-auto">
              <table className="saral-table">
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Workers</th>
                    <th>Blocks</th>
                    <th>Total Advance Paid (₹)</th>
                    <th>Total Recovered (₹)</th>
                    <th>Outstanding Due (₹)</th>
                    <th>Recovery %</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.companySummary.map((row) => (
                    <tr key={row.company}>
                      <td className="font-bold text-[#0a246a]">{row.company}</td>
                      <td className="text-center">{row.workers}</td>
                      <td className="text-center">{row.entries}</td>
                      <td className="text-right cell-green">{formatMoney(row.paid)}</td>
                      <td className="text-right cell-lavender">{formatMoney(row.rec)}</td>
                      <td className="text-right font-bold text-[#800000]">{formatMoney(row.due)}</td>
                      <td className="text-center font-bold">{row.pct}%</td>
                    </tr>
                  ))}
                  <tr className="bg-[#ffffe1] font-bold">
                    <td>TOTAL</td>
                    <td className="text-center">{preview.totalWorkers}</td>
                    <td className="text-center">{preview.totalEntries}</td>
                    <td className="text-right">{formatMoney(preview.totalPaid)}</td>
                    <td className="text-right">{formatMoney(preview.totalRec)}</td>
                    <td className="text-right text-[#800000]">{formatMoney(preview.totalDue)}</td>
                    <td className="text-center">
                      {preview.totalPaid > 0
                        ? `${((preview.totalRec / preview.totalPaid) * 100).toFixed(1)}%`
                        : '100.0%'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </fieldset>

          {/* Outstanding Balances or Selected Employee Transactions */}
          <fieldset className="saral-group">
            <legend>
              {selectedWorkerObj
                ? `${selectedWorkerObj.name} — Advance Transactions (${preview.scopeBlocks.length})`
                : 'Top 15 Outstanding Worker Balances (Click row to inspect)'}
            </legend>
            <div className="bevel-in bg-white max-h-48 overflow-auto">
              {selectedWorkerObj ? (
                <table className="saral-table">
                  <thead>
                    <tr>
                      <th>Sl.No.</th>
                      <th>Advance Name</th>
                      <th>Date</th>
                      <th>Amount (₹)</th>
                      <th>Interest (₹)</th>
                      <th>Recovered (₹)</th>
                      <th>Balance Due (₹)</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.scopeBlocks.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="text-center py-4 text-gray-600">
                          No advance entries found for {selectedWorkerObj.name} in this period/date
                          range. Switch Month-End Period to &ldquo;All Months&rdquo; or expand the
                          date range to see history.
                        </td>
                      </tr>
                    ) : (
                      preview.scopeBlocks.map((b, i) => {
                        const due = Math.max(0, b.amount + b.interest - b.recovered);
                        return (
                          <tr key={b.blockId}>
                            <td className="text-center font-bold">{i + 1}</td>
                            <td>{b.advanceName}</td>
                            <td className="text-center">{b.date}</td>
                            <td className="text-right cell-green">{formatMoney(b.amount)}</td>
                            <td className="text-right">{formatMoney(b.interest)}</td>
                            <td className="text-right cell-lavender">{formatMoney(b.recovered)}</td>
                            <td className={`text-right ${due > 0 ? 'cell-red' : 'font-bold text-[#004d00]'}`}>
                              {formatMoney(due)}
                            </td>
                            <td className="text-gray-700">{b.remarks}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="saral-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Company ID</th>
                      <th>Worker Name</th>
                      <th>Company</th>
                      <th>Blocks</th>
                      <th>Advance Paid (₹)</th>
                      <th>Recovered (₹)</th>
                      <th>Balance Due (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.topOutstanding.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="text-center py-4 text-gray-600">
                          No pending balances in this selection.
                        </td>
                      </tr>
                    ) : (
                      preview.topOutstanding.map((w, i) => (
                        <tr
                          key={w.id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            onSelectWorker(w.id);
                            onClose();
                          }}
                        >
                          <td className="text-center font-bold">{i + 1}</td>
                          <td className="font-bold text-[#0a246a] whitespace-nowrap">
                            {formatCompanyId(w.company, w.refNo, w.companyId)}
                          </td>
                          <td className="font-semibold text-[#0a246a]">{w.name}</td>
                          <td className="text-center font-bold">{w.company}</td>
                          <td className="text-center">{w.count}</td>
                          <td className="text-right cell-green">{formatMoney(w.paid)}</td>
                          <td className="text-right">{formatMoney(w.rec)}</td>
                          <td className="text-right cell-red">{formatMoney(w.due)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[#0a246a]">
              {voucherNotice ||
                `Scope: ${
                  selectedWorkerObj
                    ? `${selectedWorkerObj.name} Only`
                    : `${selectedCompany} Companies`
                } • ${
                  fromDate || toDate
                    ? `Dates: ${fromDate ? formatShortDisplayDate(fromDate) : 'Start'}–${
                        toDate ? formatShortDisplayDate(toDate) : 'End'
                      } • `
                    : 'All Dates • '
                }Output: ${
                  format === 'BOTH'
                    ? 'Excel (.xlsx) + PDF (.pdf)'
                    : format === 'EXCEL'
                      ? 'Excel (.xlsx)'
                      : 'PDF (.pdf)'
                }`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={preview.totalEntries === 0}
                onClick={handleDownloadVouchers}
                title="Download PDF containing all employee Advance Vouchers in this report (2 vouchers per page)"
                className="glossy-cyan-btn px-3 disabled:opacity-50"
              >
                Download Vouchers ({preview.totalEntries})
              </button>
              <button type="button" onClick={handleGenerate} className="glossy-cyan-btn px-4">
                Download {format === 'BOTH' ? 'Excel & PDF' : format === 'EXCEL' ? 'Excel' : 'PDF'}
              </button>
              <button type="button" onClick={onClose} className="glossy-cyan-btn px-4">
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
