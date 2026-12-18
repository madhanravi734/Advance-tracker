import React, { useMemo } from 'react';
import { buildAvailableMonths, formatMoney } from '../data/initialDataset';
import type { LedgerBlock, Worker } from '../types/ledger';
import { generateMonthEndReport } from '../utils/reportGenerator';

interface MonthlyModalProps {
  isOpen: boolean;
  workers: Worker[];
  blocks: LedgerBlock[];
  companyFilter: string;
  onClose: () => void;
  onExported: (files: string[]) => void;
}

export const MonthlyModal: React.FC<MonthlyModalProps> = ({
  isOpen,
  workers,
  blocks,
  companyFilter,
  onClose,
  onExported
}) => {
  const availableMonths = useMemo(() => buildAvailableMonths(blocks), [blocks]);

  const monthlyAgg = useMemo(() => {
    const scopedBlocks =
      companyFilter === 'ALL' ? blocks : blocks.filter((b) => b.company === companyFilter);

    return availableMonths.map((m) => {
      const mBlocks = scopedBlocks.filter((b) => b.monthKey === m.key);
      const paid = mBlocks.reduce((s, b) => s + b.amount, 0);
      const interest = mBlocks.reduce((s, b) => s + b.interest, 0);
      const emi = mBlocks.reduce((s, b) => s + b.emi, 0);
      const recovered = mBlocks.reduce((s, b) => s + b.recovered, 0);
      return {
        ...m,
        count: mBlocks.length,
        paid,
        interest,
        emi,
        recovered,
        variance: Math.max(0, paid + interest - recovered)
      };
    });
  }, [availableMonths, blocks, companyFilter]);

  const maxVal = useMemo(
    () => Math.max(1, ...monthlyAgg.map((m) => Math.max(m.paid, m.recovered))),
    [monthlyAgg]
  );

  if (!isOpen) return null;

  const handleQuickMonthExport = (monthKey: string, format: 'EXCEL' | 'PDF' | 'BOTH') => {
    const files = generateMonthEndReport({
      monthKey,
      company: companyFilter,
      format,
      workers,
      blocks
    });
    onExported(files);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div className="bevel-out w-full max-w-4xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="saral-titlebar">
          <span>Monthly Advance Given vs. Recovered Summary (FY 2025-26)</span>
          <button
            type="button"
            onClick={onClose}
            className="win-mini-btn text-black w-5 h-4"
          >
            ✕
          </button>
        </div>

        <div className="p-3 space-y-3 bg-[#d4d0c8]">
          <div className="bevel-in p-3 bg-white">
            <div className="flex items-center justify-between mb-2">
              <span className="font-bold text-[12px] text-[#0a246a]">
                Month-by-Month Advance Disbursed vs. Recovered (₹)
              </span>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 h-3 inline-block bg-emerald-500 border border-black" />
                  Advance Given
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 h-3 inline-block bg-indigo-500 border border-black" />
                  Recovered
                </span>
              </div>
            </div>

            <div className="grid grid-cols-12 gap-1.5 items-end h-36 pt-3 border-b border-gray-400">
              {monthlyAgg.map((m) => {
                const paidH = Math.max(6, Math.round((m.paid / maxVal) * 105));
                const recH = Math.max(6, Math.round((m.recovered / maxVal) * 105));
                return (
                  <div key={m.key} className="flex flex-col items-center justify-end h-full">
                    <div className="flex items-end gap-0.5 w-full justify-center">
                      <div
                        title={`${m.label} Paid: ₹${formatMoney(m.paid)}`}
                        style={{ height: `${paidH}px` }}
                        className="w-3 bg-emerald-500 border border-black"
                      />
                      <div
                        title={`${m.label} Recovered: ₹${formatMoney(m.recovered)}`}
                        style={{ height: `${recH}px` }}
                        className="w-3 bg-indigo-500 border border-black"
                      />
                    </div>
                    <span className="text-[10px] font-bold mt-1 text-gray-800">{m.shortLabel}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bevel-in max-h-56 overflow-auto bg-white">
            <table className="saral-table">
              <thead>
                <tr>
                  <th>Month (FY 25-26)</th>
                  <th>Blocks</th>
                  <th>Advance Paid (₹)</th>
                  <th>Interest (₹)</th>
                  <th>EMI Scheduled (₹)</th>
                  <th>Recovered (₹)</th>
                  <th>Balance Due (₹)</th>
                  <th>Month-End Export</th>
                </tr>
              </thead>
              <tbody>
                {monthlyAgg.map((m) => (
                  <tr key={m.key}>
                    <td className="font-bold">{m.label}</td>
                    <td className="text-center">{m.count}</td>
                    <td className="text-right cell-green">{formatMoney(m.paid)}</td>
                    <td className="text-right">{formatMoney(m.interest)}</td>
                    <td className="text-right">{formatMoney(m.emi)}</td>
                    <td className="text-right cell-lavender">{formatMoney(m.recovered)}</td>
                    <td
                      className={`text-right font-bold ${
                        m.variance > 0 ? 'text-[#800000]' : 'text-[#004d00]'
                      }`}
                    >
                      {formatMoney(m.variance)}
                    </td>
                    <td className="text-center">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleQuickMonthExport(m.key, 'EXCEL')}
                          className="win-mini-btn px-1.5 text-[10px] text-[#004d00]"
                        >
                          Excel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickMonthExport(m.key, 'PDF')}
                          className="win-mini-btn px-1.5 text-[10px] text-[#800000]"
                        >
                          PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => handleQuickMonthExport('ALL', 'BOTH')}
              className="glossy-cyan-btn px-4"
            >
              Export Both (Excel + PDF)
            </button>
            <button type="button" onClick={onClose} className="glossy-cyan-btn px-4">
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
