import React from 'react';
import { formatCompanyId, formatMoney } from '../data/initialDataset';
import type { LedgerBlock, LedgerTab, ViewMode } from '../types/ledger';

interface LedgerTableProps {
  rows: LedgerBlock[];
  activeTab: LedgerTab;
  viewMode: ViewMode;
  isAdmin: boolean;
  selectedBlockId: string | null;
  activeWorkerLabel: string;
  onChangeTab: (tab: LedgerTab) => void;
  onSelectRow: (block: LedgerBlock) => void;
  emptyMessage?: string;
}

function formatAuditShortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatRoleLabel(role?: 'admin' | 'staff'): string {
  return role === 'admin' ? 'Admin' : 'User';
}

const TABS: { key: LedgerTab; label: string }[] = [
  { key: 'ADVANCE', label: 'Advance Name' },
  { key: 'EMI', label: 'EMI Recoverable' },
  { key: 'RECEIPTS', label: 'Receipts Recovered' }
];

export const LedgerTable: React.FC<LedgerTableProps> = ({
  rows,
  activeTab,
  viewMode,
  isAdmin,
  selectedBlockId,
  activeWorkerLabel,
  onChangeTab,
  onSelectRow,
  emptyMessage
}) => {
  const showEmployeeCols = viewMode === 'MULTI';

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex flex-wrap items-end justify-between gap-2 shrink-0">
        <div className="folder-tabs" role="tablist">
          {TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeTab(tab.key)}
                className={`folder-tab ${active ? 'active' : ''}`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="text-[11px] font-bold text-black pb-1">{activeWorkerLabel}</div>
      </div>

      <div className="grid-well">
        <table className="saral-table">
          <thead>
            {activeTab === 'ADVANCE' && (
              <tr>
                <th style={{ width: '44px' }}>Sl.No.</th>
                <th>Company ID</th>
                {showEmployeeCols && (
                  <>
                    <th>Employee Name</th>
                    <th>Company</th>
                  </>
                )}
                <th>Advance Name</th>
                <th>Date</th>
                <th>Amount</th>
                <th>Interest</th>
                <th>Monthly Ded.</th>
                <th>Recovered</th>
                <th>Balance Due</th>
                <th>Remarks</th>
                {isAdmin && (
                  <>
                    <th>Entered By</th>
                    <th>Last Updated By</th>
                  </>
                )}
              </tr>
            )}

            {activeTab === 'EMI' && (
              <tr>
                <th style={{ width: '44px' }}>Sl.No.</th>
                <th>Company ID</th>
                {showEmployeeCols && (
                  <>
                    <th>Employee Name</th>
                    <th>Company</th>
                  </>
                )}
                <th>Advance Name</th>
                <th>Recover From</th>
                <th>No. of Instl.</th>
                <th>Monthly Ded.</th>
                <th>Total Payable</th>
                <th>Deducted Salary</th>
                <th>Pending Balance</th>
                {isAdmin && (
                  <>
                    <th>Entered By</th>
                    <th>Last Updated By</th>
                  </>
                )}
              </tr>
            )}

            {activeTab === 'RECEIPTS' && (
              <tr>
                <th style={{ width: '44px' }}>Sl.No.</th>
                <th>Company ID</th>
                {showEmployeeCols && (
                  <>
                    <th>Employee Name</th>
                    <th>Company</th>
                  </>
                )}
                <th>Advance Name</th>
                <th>Voucher Date</th>
                <th>Salary Deduction</th>
                <th>Direct Receipt</th>
                <th>Total Recovered</th>
                <th>Recovery Status</th>
                <th>Remarks</th>
                {isAdmin && (
                  <>
                    <th>Entered By</th>
                    <th>Last Updated By</th>
                  </>
                )}
              </tr>
            )}
          </thead>

          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={15} className="text-center py-8 text-gray-700 bg-white">
                  {emptyMessage || 'No ledger transactions found for the current filter.'}
                </td>
              </tr>
            ) : (
              rows.map((b, idx) => {
                const totalPayable = b.amount + b.interest;
                const due = Math.max(0, totalPayable - b.recovered);
                const isEqual = b.recovered >= totalPayable;
                const recoveryHighlightClass = isEqual ? 'cell-lavender' : 'cell-red';
                const isSelected = b.blockId === selectedBlockId;
                const compId = formatCompanyId(b.company, b.refNo, b.companyId);

                return (
                  <tr
                    key={b.blockId}
                    tabIndex={0}
                    onClick={() => onSelectRow(b)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectRow(b);
                      }
                    }}
                    style={{ cursor: 'pointer' }}
                    className={isSelected ? 'selected-row' : ''}
                  >
                    <td className="text-right font-semibold">
                      {showEmployeeCols ? idx + 1 : b.slNo}
                    </td>

                    <td className="font-bold text-[#0a246a] whitespace-nowrap">{compId}</td>

                    {showEmployeeCols && (
                      <>
                        <td className="font-semibold text-[#0a246a]">{b.workerName}</td>
                        <td className="text-center font-bold">{b.company}</td>
                      </>
                    )}

                    {activeTab === 'ADVANCE' && (
                      <>
                        <td>{b.advanceName}</td>
                        <td className="text-center">{b.date}</td>
                        <td className="text-right cell-green">{formatMoney(b.amount)}</td>
                        <td className="text-right cell-green">{formatMoney(b.interest)}</td>
                        <td className={`text-right ${recoveryHighlightClass}`}>
                          {b.emi > 0 ? formatMoney(b.emi) : 'Admin Pending'}
                        </td>
                        <td className="text-right">{formatMoney(b.recovered)}</td>
                        <td
                          className={`text-right font-bold ${
                            due > 0 ? 'text-[#800000]' : 'text-[#004d00]'
                          }`}
                        >
                          {formatMoney(due)}
                        </td>
                        <td className="text-gray-700">{b.remarks}</td>
                      </>
                    )}

                    {activeTab === 'EMI' && (
                      <>
                        <td>{b.advanceName}</td>
                        <td className="text-center">{b.monthLabel}</td>
                        <td className="text-center">{b.emi > 0 ? b.installments : '-'}</td>
                        <td className={`text-right ${recoveryHighlightClass}`}>
                          {b.emi > 0 ? formatMoney(b.emi) : 'Admin Pending'}
                        </td>
                        <td className="text-right cell-green">{formatMoney(totalPayable)}</td>
                        <td className="text-right">{formatMoney(b.deductedFromSalary)}</td>
                        <td
                          className={`text-right font-bold ${
                            due > 0 ? 'text-[#800000]' : 'text-[#004d00]'
                          }`}
                        >
                          {formatMoney(due)}
                        </td>
                      </>
                    )}

                    {activeTab === 'RECEIPTS' && (
                      <>
                        <td>{b.advanceName}</td>
                        <td className="text-center">{b.date}</td>
                        <td className="text-right">{formatMoney(b.deductedFromSalary)}</td>
                        <td className="text-right">{formatMoney(b.directReceipts)}</td>
                        <td className={`text-right ${recoveryHighlightClass}`}>
                          {formatMoney(b.recovered)}
                        </td>
                        <td
                          className={`text-center font-semibold ${
                            isEqual ? 'text-[#000080]' : 'text-[#800000]'
                          }`}
                        >
                          {isEqual ? 'Settled (100%)' : 'Partial / Due'}
                        </td>
                        <td className="text-gray-700">{b.remarks}</td>
                      </>
                    )}

                    {isAdmin && (
                      <>
                        <td
                          title={b.enteredByEmail || ''}
                          className="text-[11px] text-[#0a246a]"
                        >
                          {b.enteredByName ? (
                            <>
                              <span className="font-semibold">{b.enteredByName}</span>{' '}
                              <span className="text-[10px] text-gray-600">
                                ({formatRoleLabel(b.enteredByRole)}
                                {b.enteredAt ? ` • ${formatAuditShortDate(b.enteredAt)}` : ''})
                              </span>
                            </>
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        <td
                          title={b.updatedByEmail || b.enteredByEmail || ''}
                          className="text-[11px] text-gray-800"
                        >
                          {b.updatedByName || b.enteredByName ? (
                            <>
                              <span className="font-semibold">
                                {b.updatedByName || b.enteredByName}
                              </span>{' '}
                              <span className="text-[10px] text-gray-600">
                                ({formatRoleLabel(b.updatedByRole || b.enteredByRole)}
                                {b.updatedAt ? ` • ${formatAuditShortDate(b.updatedAt)}` : ''})
                              </span>
                            </>
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
