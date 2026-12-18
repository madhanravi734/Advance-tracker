import React, { useEffect, useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import { formatCompanyId, formatMoney } from '../data/initialDataset';
import type { LedgerBlock, Worker } from '../types/ledger';
import { amountToRupeesWords } from '../utils/numberToWords';

interface PaymentVoucherDrawerProps {
  isOpen: boolean;
  worker: Worker | undefined;
  workerBlocks: LedgerBlock[];
  selectedBlockId: string | null;
  onSelectBlockId: (blockId: string) => void;
  onClose: () => void;
}

export const PaymentVoucherDrawer: React.FC<PaymentVoucherDrawerProps> = ({
  isOpen,
  worker,
  workerBlocks,
  selectedBlockId,
  onSelectBlockId,
  onClose
}) => {
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Bank / UPI' | 'Cheque'>('Cash');
  const [chequeNo, setChequeNo] = useState<string>('');

  // Sort chronologically (slNo ascending) so Voucher #1 is earliest and latest is last
  const chronologicalBlocks = useMemo(
    () =>
      [...workerBlocks].sort((a, b) => {
        if (a.slNo !== b.slNo) return a.slNo - b.slNo;
        return a.isoDate.localeCompare(b.isoDate);
      }),
    [workerBlocks]
  );

  const activeBlock = useMemo(() => {
    if (chronologicalBlocks.length === 0) return undefined;
    if (selectedBlockId) {
      const match = chronologicalBlocks.find((b) => b.blockId === selectedBlockId);
      if (match) return match;
    }
    return chronologicalBlocks[chronologicalBlocks.length - 1];
  }, [chronologicalBlocks, selectedBlockId]);


  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('voucher-print-active');
    } else {
      document.body.classList.remove('voucher-print-active');
    }
    return () => {
      document.body.classList.remove('voucher-print-active');
    };
  }, [isOpen]);

  if (!isOpen || !worker) return null;

  const companyId = formatCompanyId(worker.company, worker.refNo, worker.companyId);

  const voucherData = (() => {
    if (!activeBlock) return null;
    const activeIdx = chronologicalBlocks.findIndex((b) => b.blockId === activeBlock.blockId);
    const previousBlocks = activeIdx > 0 ? chronologicalBlocks.slice(0, activeIdx) : [];

    const prevAdvanceTotal = previousBlocks.reduce((s, b) => s + b.amount, 0);
    const prevInterestTotal = previousBlocks.reduce((s, b) => s + b.interest, 0);
    const prevRecovered = previousBlocks.reduce((s, b) => s + b.recovered, 0);
    const prevBalanceDue = Math.max(0, prevAdvanceTotal + prevInterestTotal - prevRecovered);

    const presentAmount = activeBlock.amount;
    const presentPayable = activeBlock.amount + activeBlock.interest;
    const presentBalanceDue = Math.max(0, presentPayable - activeBlock.recovered);
    const combinedTotalAdvance = prevAdvanceTotal + presentAmount;
    const combinedBalanceDue = prevBalanceDue + presentBalanceDue;

    const refCode = `VCH-${companyId}-${String(activeBlock.slNo).padStart(2, '0')}`;
    const amountWords = amountToRupeesWords(presentAmount);

    return {
      previousBlocks,
      prevAdvanceTotal,
      prevRecovered,
      prevBalanceDue,
      presentAmount,
      presentBalanceDue,
      combinedTotalAdvance,
      combinedBalanceDue,
      refCode,
      amountWords
    };
  })();

  const handleDownloadPdf = () => {
    if (!activeBlock || !voucherData) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const left = 54;
    const width = doc.internal.pageSize.getWidth() - left * 2;
    const midX = left + width * 0.55;

    // Title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(0, 0, 0);
    doc.text('Advance Voucher', doc.internal.pageSize.getWidth() / 2, 54, { align: 'center' });

    // Ref No
    doc.setFontSize(10);
    doc.text(`Ref No: ${voucherData.refCode}`, left, 78);

    let y = 90;
    const drawRow = (h: number) => {
      doc.setLineWidth(0.8);
      doc.rect(left, y, width, h);
      y += h;
    };

    // Row 1: Amount | Date
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.rect(left, y, width, 20);
    doc.line(midX, y, midX, y + 20);
    doc.text(`Amount: Rs. ${formatMoney(voucherData.presentAmount)}`, left + 6, y + 13.5);
    doc.text(`Date: ${activeBlock.date}`, midX + 6, y + 13.5);
    y += 20;

    // Row 2: Method of Payment header
    doc.rect(left, y, width, 18);
    doc.text('Method of Payment', left + width / 2, y + 12.5, { align: 'center' });
    y += 18;

    // Row 3: Method | Check#
    doc.setFont('helvetica', 'normal');
    doc.rect(left, y, width, 20);
    doc.line(midX, y, midX, y + 20);
    doc.text(`${paymentMethod}: Rs. ${formatMoney(voucherData.presentAmount)}`, left + 6, y + 13.5);
    doc.text(`Check#: ${chequeNo.trim() || '—'}`, midX + 6, y + 13.5);
    y += 20;

    // Row 4: To
    doc.rect(left, y, width, 20);
    doc.setFont('helvetica', 'bold');
    doc.text(`To: ${worker.name} (${companyId} • ${worker.company})`, left + 6, y + 13.5);
    y += 20;

    // Row 5: The Sum of
    doc.rect(left, y, width, 22);
    doc.setFont('helvetica', 'normal');
    const wordsLines = doc.splitTextToSize(`The Sum of: ${voucherData.amountWords}`, width - 12);
    doc.text(wordsLines[0] || '', left + 6, y + 14.5);
    y += 22;

    // Row 6: Being | Payee
    const beingSplitX = left + width * 0.65;
    const beingH = voucherData.previousBlocks.length > 0 ? 104 : 76;
    doc.rect(left, y, width, beingH);
    doc.line(beingSplitX, y, beingSplitX, y + beingH);

    doc.setFont('helvetica', 'bold');
    doc.text('Being:', left + 6, y + 14);
    doc.setFont('helvetica', 'normal');
    const desc = `${activeBlock.advanceName.toUpperCase()} (${activeBlock.monthLabel})${
      activeBlock.remarks ? ` — ${activeBlock.remarks}` : ''
    }`;
    const beingTextX = left + 40;
    const beingMaxW = beingSplitX - beingTextX - 8;
    const descLines = doc.splitTextToSize(desc, beingMaxW);
    doc.text(descLines.slice(0, 2), beingTextX, y + 14);

    if (voucherData.previousBlocks.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Previous vs Present Advance Summary:', left + 6, y + 44);
      doc.setFont('helvetica', 'normal');
      doc.text(
        `• Previous Advance(s) (${voucherData.previousBlocks.length}): Rs. ${formatMoney(
          voucherData.prevAdvanceTotal
        )}  (Prev Due: Rs. ${formatMoney(voucherData.prevBalanceDue)})`,
        left + 10,
        y + 58
      );
      doc.text(
        `• Present Advance (This Voucher): Rs. ${formatMoney(voucherData.presentAmount)}`,
        left + 10,
        y + 72
      );
      doc.setFont('helvetica', 'bold');
      doc.text(
        `• Combined Total Advance: Rs. ${formatMoney(
          voucherData.combinedTotalAdvance
        )}  |  Net Due: Rs. ${formatMoney(voucherData.combinedBalanceDue)}`,
        left + 10,
        y + 88
      );
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('Voucher Status: First Advance Issued for Employee', left + 6, y + 44);
      doc.setFont('helvetica', 'normal');
      doc.text(
        `Present Advance: Rs. ${formatMoney(voucherData.presentAmount)}  |  Balance Due: Rs. ${formatMoney(
          voucherData.presentBalanceDue
        )}`,
        left + 6,
        y + 59
      );
    }

    // Payee column
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'bold');
    doc.text('Payee:', beingSplitX + 6, y + 14);
    doc.setFont('helvetica', 'normal');
    const payeeLines = doc.splitTextToSize(`${worker.name}\nID: ${companyId}`, left + width - beingSplitX - 12);
    doc.text(payeeLines, beingSplitX + 6, y + 29);
    y += beingH;

    // Row 7: Approved By | Verified By | Signature
    const col1 = left + width * 0.34;
    const col2 = left + width * 0.68;
    const sigH = 58;
    drawRow(sigH);
    const sigTop = y - sigH;
    doc.line(col1, sigTop, col1, y);
    doc.line(col2, sigTop, col2, y);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Approved By:', left + 6, sigTop + 14);

    doc.setFont('helvetica', 'bold');
    doc.text('Verified By:', col1 + 6, sigTop + 14);

    doc.setFont('helvetica', 'bold');
    doc.text('Signature:', col2 + 6, sigTop + 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Employee / Receiver Signature', col2 + 6, y - 8);

    // Outer compact voucher border
    doc.setDrawColor(0);
    doc.setLineWidth(1.1);
    doc.rect(40, 26, doc.internal.pageSize.getWidth() - 80, y - 12);

    doc.save(`${voucherData.refCode}_${worker.name.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex justify-end voucher-modal-backdrop"
      onClick={onClose}
    >
      <div
        className="bevel-out w-full max-w-xl h-full flex flex-col shadow-2xl voucher-drawer-panel"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Title Bar (hidden during print) */}
        <div className="saral-titlebar shrink-0 no-print">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-4 h-4 bg-amber-300 text-[#0a246a] font-extrabold text-[10px] border border-white leading-none">
              AV
            </span>
            <span>
              Advance Voucher — {worker.name} ({companyId})
            </span>
          </div>
          <button type="button" onClick={onClose} className="win-mini-btn text-black w-5 h-4">
            ✕
          </button>
        </div>

        {/* Voucher Controls Bar (hidden during print) */}
        <div className="bg-[#dcd8d0] border-b border-[#808080] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0 no-print">
          <div className="flex flex-wrap items-center gap-2">
            {chronologicalBlocks.length > 0 && (
              <>
                <span className="font-bold text-black">Select Advance:</span>
                <select
                  value={activeBlock?.blockId ?? ''}
                  onChange={(e) => onSelectBlockId(e.target.value)}
                  className="win-select text-[11px] h-[22px] py-0"
                >
                  {chronologicalBlocks.map((b, idx) => (
                    <option key={b.blockId} value={b.blockId}>
                      Voucher #{idx + 1} • {b.date} • ₹{formatMoney(b.amount)} ({b.advanceName})
                      {idx === chronologicalBlocks.length - 1 ? ' — Latest' : ''}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-black">Payment Mode:</span>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as 'Cash' | 'Bank / UPI' | 'Cheque')}
              className="win-select text-[11px] h-[22px] py-0"
            >
              <option value="Cash">Cash</option>
              <option value="Bank / UPI">Bank / UPI</option>
              <option value="Cheque">Cheque</option>
            </select>
            <input
              type="text"
              value={chequeNo}
              onChange={(e) => setChequeNo(e.target.value)}
              placeholder="Check# / UTR"
              className="win-input w-24 text-[11px] h-[22px]"
            />
          </div>
        </div>

        {/* Printable Voucher Sheet */}
        <div className="flex-1 overflow-y-auto p-3 bg-[#d4d0c8] voucher-scroll-wrap">
          {!activeBlock || !voucherData ? (
            <div className="bevel-in bg-white p-5 text-center space-y-2">
              <div className="font-bold text-[#0a246a] text-[12px]">
                No Advance Entries Yet for {worker.name} ({companyId})
              </div>
              <p className="text-[11px] text-gray-700">
                Enter an advance amount and click <strong>Save</strong> to automatically generate
                their first Advance Voucher here.
              </p>
            </div>
          ) : (
            <div className="voucher-print-sheet bg-white border-2 border-black p-3.5 max-w-[520px] mx-auto shadow-md text-black">
              <h2 className="text-center text-lg font-bold tracking-tight mb-2.5">
                Advance Voucher
              </h2>

              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px]">
                <div>
                  <span className="font-bold underline">Ref No:</span>{' '}
                  <span className="font-bold text-[#0a246a]">{voucherData.refCode}</span>
                </div>
                <div className="text-[10.5px] font-semibold text-gray-700">
                  {voucherData.previousBlocks.length > 0
                    ? `Advance #${voucherData.previousBlocks.length + 1}`
                    : 'First Advance Voucher'}
                </div>
              </div>

              <div className="border-2 border-black text-[11px]">
                {/* Row 1: Amount | Date */}
                <div className="grid grid-cols-12 border-b border-black">
                  <div className="col-span-7 px-2 py-1 border-r border-black font-bold">
                    Amount:{' '}
                    <span className="tabular-nums">₹{formatMoney(voucherData.presentAmount)}</span>
                  </div>
                  <div className="col-span-5 px-2 py-1 font-bold">
                    Date: <span>{activeBlock.date}</span>
                  </div>
                </div>

                {/* Row 2: Method of Payment Header */}
                <div className="border-b border-black text-center font-bold py-0.5 bg-[#f3f3f3]">
                  Method of Payment
                </div>

                {/* Row 3: Method | Check# */}
                <div className="grid grid-cols-12 border-b border-black">
                  <div className="col-span-7 px-2 py-1 border-r border-black">
                    <span className="font-semibold">{paymentMethod}:</span>{' '}
                    <span className="tabular-nums font-bold">
                      ₹{formatMoney(voucherData.presentAmount)}
                    </span>
                  </div>
                  <div className="col-span-5 px-2 py-1">
                    <span className="font-semibold underline">Check#:</span>{' '}
                    <span>{chequeNo.trim() || '—'}</span>
                  </div>
                </div>

                {/* Row 4: To */}
                <div className="border-b border-black px-2 py-1">
                  <span className="font-bold">To:</span>{' '}
                  <span className="font-bold text-[#0a246a]">
                    {worker.name} ({companyId} • {worker.company})
                  </span>
                </div>

                {/* Row 5: The Sum of */}
                <div className="border-b border-black px-2 py-1">
                  <span className="font-semibold">The Sum of:</span>{' '}
                  <span className="font-bold">{voucherData.amountWords}</span>
                </div>

                {/* Row 6: Being | Payee */}
                <div className="grid grid-cols-12 border-b border-black">
                  <div className="col-span-8 px-2 py-1.5 border-r border-black space-y-1.5 min-h-[86px]">
                    <div>
                      <span className="font-bold">Being:</span>{' '}
                      <span className="font-semibold underline uppercase">
                        {activeBlock.advanceName}
                      </span>{' '}
                      <span>({activeBlock.monthLabel})</span>
                      {activeBlock.remarks ? (
                        <div className="text-[10.5px] text-gray-700 mt-0.5">
                          Remark: {activeBlock.remarks}
                        </div>
                      ) : null}
                    </div>

                    {voucherData.previousBlocks.length > 0 ? (
                      <div className="border border-black bg-[#ffffe1] p-1.5 text-[10px] space-y-0.5">
                        <div className="font-bold text-[#0a246a] border-b border-[#808080] pb-0.5">
                          Previous vs Present Advance Breakdown
                        </div>
                        <div className="grid grid-cols-2 gap-x-2">
                          <span>
                            Previous Advances ({voucherData.previousBlocks.length}):
                          </span>
                          <span className="text-right font-semibold tabular-nums">
                            ₹{formatMoney(voucherData.prevAdvanceTotal)} (Due: ₹
                            {formatMoney(voucherData.prevBalanceDue)})
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-2">
                          <span className="font-bold text-[#004d00]">
                            Present Advance (This Voucher):
                          </span>
                          <span className="text-right font-bold text-[#004d00] tabular-nums">
                            ₹{formatMoney(voucherData.presentAmount)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-2 border-t border-[#808080] pt-0.5 font-bold">
                          <span>Combined Total / Net Due:</span>
                          <span className="text-right text-[#800000] tabular-nums">
                            ₹{formatMoney(voucherData.combinedTotalAdvance)} / ₹
                            {formatMoney(voucherData.combinedBalanceDue)}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="border border-[#808080] bg-[#f8fafc] px-2 py-0.5 text-[10px] text-[#0a246a] font-semibold">
                        First Advance Issued • Total Advance: ₹
                        {formatMoney(voucherData.presentAmount)} • Balance Due: ₹
                        {formatMoney(voucherData.presentBalanceDue)}
                      </div>
                    )}
                  </div>

                  <div className="col-span-4 px-2 py-1.5 flex flex-col justify-between">
                    <div>
                      <div className="font-bold underline mb-0.5">Payee:</div>
                      <div className="font-bold text-[#0a246a]">{worker.name}</div>
                      <div className="text-[10.5px] text-gray-700 mt-0.5">ID: {companyId}</div>
                      <div className="text-[10.5px] text-gray-700">Unit: {worker.company}</div>
                    </div>
                  </div>
                </div>

                {/* Row 7: Approved By | Verified By | Signature */}
                <div className="grid grid-cols-12 min-h-[60px]">
                  <div className="col-span-4 px-2 py-1.5 border-r border-black flex flex-col justify-between">
                    <div className="font-bold">Approved By:</div>
                    <div className="h-4" />
                  </div>

                  <div className="col-span-4 px-2 py-1.5 border-r border-black flex flex-col justify-between">
                    <div className="font-bold">Verified By:</div>
                    <div className="h-4" />
                  </div>

                  <div className="col-span-4 px-2 py-1.5 flex flex-col justify-between">
                    <div className="font-bold">Signature:</div>
                    <div className="border-t border-dotted border-black pt-0.5 text-[9.5px] text-gray-600 text-center">
                      Payee / Employee Signature
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions (hidden during print) */}
        <div className="p-2 bg-[#d4d0c8] border-t border-[#808080] flex flex-wrap items-center justify-between gap-2 shrink-0 no-print">
          <span className="text-[11px] font-semibold text-[#0a246a]">
            {chronologicalBlocks.length > 1
              ? `${chronologicalBlocks.length} vouchers recorded for ${worker.name}`
              : 'Auto-generated Advance Voucher'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!activeBlock}
              onClick={handleDownloadPdf}
              className="glossy-cyan-btn px-3 disabled:opacity-50"
            >
              Download Voucher PDF
            </button>
            <button
              type="button"
              disabled={!activeBlock}
              onClick={() => window.print()}
              className="glossy-cyan-btn px-3 disabled:opacity-50"
            >
              Print Voucher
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
