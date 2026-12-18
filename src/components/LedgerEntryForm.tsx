import React, { useMemo, useState } from 'react';
import { ADVANCE_TYPES, formatMoney, formatMonthLabelFromIso } from '../data/initialDataset';
import type { ViewMode } from '../types/ledger';

export interface EntryFormState {
  slNo: number;
  advanceName: string;
  isoDate: string;
  amount: string;
  interest: string;
  instlAmount: string;
  deductedFromSalary: string;
  recoverFrom: string;
  noRecovery: boolean;
  remarks: string;
}

interface LedgerEntryFormProps {
  form: EntryFormState;
  viewMode: ViewMode;
  userRole: 'admin' | 'staff';
  isEditingRow?: boolean;
  advanceTypes?: string[];
  onAddAdvanceType?: (newType: string) => void;
  onChangeForm: (patch: Partial<EntryFormState>) => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onAddEntry: () => void;
  onResetForm: () => void;
  onClearSelectedRow?: () => void;
  onApplyMonthlyDeduction?: () => void;
}

export const LedgerEntryForm: React.FC<LedgerEntryFormProps> = ({
  form,
  viewMode,
  userRole,
  isEditingRow = false,
  advanceTypes = ADVANCE_TYPES,
  onAddAdvanceType,
  onChangeForm,
  onChangeViewMode,
  onClearSelectedRow,
  onApplyMonthlyDeduction
}) => {
  const isAdmin = userRole === 'admin';
  const [isAddingType, setIsAddingType] = useState(false);
  const [newTypeInput, setNewTypeInput] = useState('');

  const availableTypes = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of [...advanceTypes, form.advanceName]) {
      const trimmed = String(item ?? '').trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(trimmed);
      }
    }
    return list;
  }, [advanceTypes, form.advanceName]);

  const cycleAdvanceType = () => {
    if (availableTypes.length === 0) return;
    const idx = availableTypes.findIndex(
      (t) => t.toLowerCase() === form.advanceName.trim().toLowerCase()
    );
    const next = availableTypes[(idx + 1) % availableTypes.length];
    onChangeForm({ advanceName: next });
  };

  const handleConfirmNewType = () => {
    const clean = newTypeInput.trim();
    if (!clean) return;
    const existing = availableTypes.find((t) => t.toLowerCase() === clean.toLowerCase());
    const finalName = existing || clean;
    if (!existing && onAddAdvanceType) {
      onAddAdvanceType(finalName);
    }
    onChangeForm({ advanceName: finalName });
    setIsAddingType(false);
    setNewTypeInput('');
  };

  const autoFillInstallment = () => {
    const amt = form.amount || '2500.00';
    onChangeForm({ amount: amt, instlAmount: isAdmin ? amt : '' });
  };

  const calcInterest = () => {
    onChangeForm({ interest: '0.00' });
  };

  const amtNum = parseFloat(form.amount) || 0;
  const intNum = parseFloat(form.interest) || 0;
  const emiNum = parseFloat(form.instlAmount) || 0;
  const totalPayable = amtNum + intNum;
  const estMonths =
    totalPayable > 0 && emiNum > 0 ? Math.ceil(totalPayable / emiNum) : 0;

  return (
    <div className="bevel-out-thin p-1.5 space-y-1 bg-[#d4d0c8]">
      {/* Row 1: Sl. No, Advance Name, Date, Amount, Interest Amt (Admin only) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-1.5 items-end">
        <div className="md:col-span-1">
          <label className="block text-[10.5px] mb-0.5 text-black">Sl. No.</label>
          <input
            type="text"
            readOnly
            value={form.slNo}
            className="win-input w-full text-right font-bold tabular-nums"
          />
        </div>

        <div className="md:col-span-5">
          <label className="block text-[11px] mb-0.5 text-black">Advance Name</label>
          {isAddingType ? (
            <div className="flex items-center gap-1">
              <input
                type="text"
                autoFocus
                value={newTypeInput}
                onChange={(e) => setNewTypeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleConfirmNewType();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setIsAddingType(false);
                    setNewTypeInput('');
                  }
                }}
                placeholder="Enter new advance name..."
                className="win-input flex-1 min-w-0 font-bold text-[#0a246a] bg-[#fffff0]"
              />
              <button
                type="button"
                onClick={handleConfirmNewType}
                className="win-mini-btn px-2 text-[#004d00] shrink-0"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsAddingType(false);
                  setNewTypeInput('');
                }}
                className="win-mini-btn px-2 shrink-0"
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <select
                value={form.advanceName}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__NEW_ADVANCE_TYPE__') {
                    setIsAddingType(true);
                    setNewTypeInput('');
                    return;
                  }
                  onChangeForm({ advanceName: val });
                }}
                className="win-select w-full"
              >
                {availableTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
                <option value="__NEW_ADVANCE_TYPE__">+ Add New Advance Name...</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  setIsAddingType(true);
                  setNewTypeInput('');
                }}
                title="Add New Advance Name"
                className="win-mini-btn text-[#0a246a] font-bold shrink-0"
              >
                +
              </button>
              <button
                type="button"
                onClick={cycleAdvanceType}
                title="Cycle Advance Type"
                className="win-mini-btn shrink-0"
              >
                ...
              </button>
            </div>
          )}
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] mb-0.5 text-black">Date</label>
          <input
            type="date"
            value={form.isoDate}
            onChange={(e) => {
              const iso = e.target.value;
              onChangeForm({
                isoDate: iso,
                recoverFrom: iso ? formatMonthLabelFromIso(iso) : form.recoverFrom
              });
            }}
            className="win-input w-full"
          />
        </div>

        <div className={isAdmin ? 'md:col-span-2' : 'md:col-span-4'}>
          <label className="block text-[11px] mb-0.5 text-black font-bold">
            {isAdmin ? 'Amount' : 'Total Advance Amount (₹)'}
          </label>
          <div className="flex items-center gap-1">
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="0.00"
              value={form.amount}
              onChange={(e) => onChangeForm({ amount: e.target.value })}
              className="win-input w-full text-right tabular-nums font-bold"
            />
            {isAdmin && (
              <button
                type="button"
                onClick={autoFillInstallment}
                title="Fill Standard Amount (₹2,500)"
                className="win-mini-btn shrink-0"
              >
                F
              </button>
            )}
          </div>
        </div>

        {isAdmin && (
          <div className="md:col-span-2">
            <label className="block text-[11px] mb-0.5 text-black">Interest Amt</label>
            <div className="flex items-center gap-1">
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.interest}
                onChange={(e) => onChangeForm({ interest: e.target.value })}
                className="win-input w-full text-right tabular-nums"
              />
              <button
                type="button"
                onClick={calcInterest}
                title="Reset Interest to 0.00"
                className="win-mini-btn shrink-0"
              >
                I
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Row 2: Role-specific */}
      {isAdmin ? (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-1.5 items-end">
          <div className="md:col-span-2 flex flex-col gap-0.5 pb-0.5">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px]">
              <input
                type="radio"
                name="ledgerViewMode"
                checked={viewMode === 'SINGLE'}
                onChange={() => onChangeViewMode('SINGLE')}
              />
              <span className="font-semibold">Single Employee</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px]">
              <input
                type="radio"
                name="ledgerViewMode"
                checked={viewMode === 'MULTI'}
                onChange={() => onChangeViewMode('MULTI')}
              />
              <span className="font-semibold">All Employees</span>
            </label>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] mb-0.5 text-[#0a246a] font-bold">
              Monthly Deduction (₹)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="e.g. 6000"
              value={form.instlAmount}
              onChange={(e) => onChangeForm({ instlAmount: e.target.value })}
              className="win-input w-full text-right tabular-nums font-bold"
            />
            {estMonths > 0 && (
              <div className="text-[10px] text-[#0a246a] font-semibold mt-0.5 truncate">
                {estMonths} mo × ₹{formatMoney(emiNum)}
              </div>
            )}
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] mb-0.5 text-black">
              {isEditingRow ? 'Salary Deducted (₹)' : 'Recover From'}
            </label>
            {isEditingRow ? (
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.deductedFromSalary}
                  onChange={(e) => onChangeForm({ deductedFromSalary: e.target.value })}
                  className="win-input w-full text-right tabular-nums"
                />
                {onApplyMonthlyDeduction && (
                  <button
                    type="button"
                    onClick={onApplyMonthlyDeduction}
                    title="Deduct 1 monthly installment from salary now"
                    className="win-mini-btn px-1.5 text-[10px] font-bold text-[#004d00] shrink-0 whitespace-nowrap"
                  >
                    -1 Mo
                  </button>
                )}
              </div>
            ) : (
              <input
                type="text"
                value={form.recoverFrom}
                onChange={(e) => onChangeForm({ recoverFrom: e.target.value })}
                placeholder="Dec-2026"
                className="win-input w-full"
              />
            )}
          </div>

          {isEditingRow && (
            <div className="md:col-span-1">
              <label className="block text-[11px] mb-0.5 text-black">From</label>
              <input
                type="text"
                value={form.recoverFrom}
                onChange={(e) => onChangeForm({ recoverFrom: e.target.value })}
                placeholder="Dec-2026"
                className="win-input w-full"
              />
            </div>
          )}

          <div className={`${isEditingRow ? 'md:col-span-2' : 'md:col-span-3'} pb-0.5 flex items-center justify-between gap-1`}>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px]">
              <input
                type="checkbox"
                checked={form.noRecovery}
                onChange={(e) => onChangeForm({ noRecovery: e.target.checked })}
              />
              <span>No Recovery</span>
            </label>
            {isEditingRow && onClearSelectedRow && (
              <button
                type="button"
                onClick={onClearSelectedRow}
                title="Clear row selection to add another advance for this same employee"
                className="win-mini-btn px-1.5 text-[10px] font-bold text-[#0a246a] whitespace-nowrap"
              >
                + Add Amt
              </button>
            )}
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] mb-0.5 text-black">Remarks</label>
            <input
              type="text"
              value={form.remarks}
              onChange={(e) => onChangeForm({ remarks: e.target.value })}
              placeholder="Enter voucher or site remark..."
              className="win-input w-full"
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-1.5 items-center">
          <div className="md:col-span-7 bevel-in bg-[#ffffe1] px-2 py-0.5 text-[10.5px] text-[#0a246a] font-semibold">
            Staff Entry Mode: Create new employees and enter their Total Advance Amount. Monthly
            salary deductions can only be set by Admin.
          </div>
          <div className="md:col-span-5">
            <label className="block text-[11px] mb-0.5 text-black">Remarks</label>
            <input
              type="text"
              value={form.remarks}
              onChange={(e) => onChangeForm({ remarks: e.target.value })}
              placeholder="Enter voucher or site remark..."
              className="win-input w-full"
            />
          </div>
        </div>
      )}
    </div>
  );
};
