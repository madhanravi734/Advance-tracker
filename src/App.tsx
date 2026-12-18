import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ADVANCE_TYPES,
  buildWorkerStatsIndex,
  EMPTY_WORKER_STATS,
  formatCompanyId,
  formatMoney,
  formatMonthLabelFromIso,
  getSystemMonthInfo,
  normalizeCompanyCode
} from './data/initialDataset';
import { EmployeePhotoCard } from './components/EmployeePhotoCard';
import { EmployeeSelector } from './components/EmployeeSelector';
import { LedgerEntryForm, type EntryFormState } from './components/LedgerEntryForm';
import { LedgerTable } from './components/LedgerTable';
import { LoginScreen } from './components/LoginScreen';
import { MonthlyModal } from './components/MonthlyModal';
import { useOnlineStatus } from './components/OfflineIndicator';
import { PaymentVoucherDrawer } from './components/PaymentVoucherDrawer';
import { ReportModal } from './components/ReportModal';
import { UsersModal } from './components/UsersModal';
import type {
  LedgerBlock,
  LedgerTab,
  ReportFormat,
  StatusFilter,
  ViewMode,
  Worker
} from './types/ledger';
import {
  listAuthorizedUsers,
  MAX_STAFF_USERS,
  type AuthSession
} from './utils/clientAuth';
import {
  downloadOpeningBalanceTemplate,
  enqueueOfflineSyncOp,
  flushOfflineSyncQueue,
  importLedgerSpreadsheet,
  loadOfflineSyncQueue,
  loadPersistedLedger,
  normalizeLedgerData,
  persistLedger
} from './utils/ledgerStorage';
import {
  compressImageFile,
  deleteEmployeePhoto,
  loadAllEmployeePhotos,
  resolveWorkerPhoto,
  saveEmployeePhoto
} from './utils/photoStore';

function createDefaultForm(): EntryFormState {
  const sys = getSystemMonthInfo();
  return {
    slNo: 1,
    advanceName: 'Salary Advance',
    isoDate: sys.isoDate,
    amount: '',
    interest: '0.00',
    instlAmount: '',
    deductedFromSalary: '0.00',
    recoverFrom: sys.monthLabel,
    noRecovery: false,
    remarks: ''
  };
}

const CUSTOM_COMPANIES_KEY = 'advance_tracker_custom_companies_v1';
const CUSTOM_ADVANCE_TYPES_KEY = 'advance_tracker_custom_advance_types_v1';

function loadCustomCompanies(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_COMPANIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((c) => normalizeCompanyCode(String(c))).filter(Boolean);
  } catch {
    return [];
  }
}

function loadCustomAdvanceTypes(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_ADVANCE_TYPES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((t) => String(t).trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export default function App() {
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [staffCount, setStaffCount] = useState<number>(0);
  const [usersOpen, setUsersOpen] = useState(false);
  const [mongoSynced, setMongoSynced] = useState<boolean>(false);
  const isOnline = useOnlineStatus();

  const initialLedger = useMemo(() => loadPersistedLedger(), []);
  const [workers, setWorkers] = useState<Worker[]>(initialLedger.workers);
  const [blocks, setBlocks] = useState<LedgerBlock[]>(initialLedger.blocks);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [customCompanies, setCustomCompanies] = useState<string[]>(() => loadCustomCompanies());
  const [customAdvanceTypes, setCustomAdvanceTypes] = useState<string[]>(() =>
    loadCustomAdvanceTypes()
  );
  const [isAddingOrg, setIsAddingOrg] = useState<boolean>(false);
  const [newOrgInput, setNewOrgInput] = useState<string>('');

  const [selectedWorkerId, setSelectedWorkerId] = useState<string>(
    initialLedger.workers[0]?.id ?? ''
  );
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [isNewMode, setIsNewMode] = useState<boolean>(false);
  const [newWorkerName, setNewWorkerName] = useState<string>('');
  const [newWorkerCompanyId, setNewWorkerCompanyId] = useState<string>('');
  const [newWorkerCompany, setNewWorkerCompany] = useState<string>('SVJ');
  const [stagedNewPhoto, setStagedNewPhoto] = useState<string | undefined>(undefined);
  const [isEditingWorkerName, setIsEditingWorkerName] = useState<boolean>(false);
  const [editedWorkerName, setEditedWorkerName] = useState<string>('');
  const [isEditingWorkerId, setIsEditingWorkerId] = useState<boolean>(false);
  const [editedWorkerCompanyId, setEditedWorkerCompanyId] = useState<string>('');
  const [deleteWorkerTarget, setDeleteWorkerTarget] = useState<Worker | null>(null);
  const [isDeletingWorker, setIsDeletingWorker] = useState<boolean>(false);

  const [companyFilter, setCompanyFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<ViewMode>('SINGLE');
  const [activeTab, setActiveTab] = useState<LedgerTab>('ADVANCE');

  const [form, setForm] = useState<EntryFormState>(() => createDefaultForm());
  const lastAutoMonthKeyRef = useRef<string>(getSystemMonthInfo().monthKey);
  const [reportOpen, setReportOpen] = useState(false);
  const [monthlyOpen, setMonthlyOpen] = useState(false);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [voucherBlockId, setVoucherBlockId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>(
    `Ready — Loaded ${initialLedger.workers.length} workers & ${initialLedger.blocks.length} ledger blocks.`
  );

  const spreadsheetInputRef = useRef<HTMLInputElement>(null);
  const mainWindowRef = useRef<HTMLDivElement>(null);
  const keyActionRef = useRef<(e: KeyboardEvent) => void>(() => {});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyActionRef.current(e);
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  useEffect(() => {
    if (authSession) {
      mainWindowRef.current?.focus({ preventScroll: true });
    }
  }, [authSession]);

  const sendWithOfflineQueue = useCallback(
    async (
      url: string,
      method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
      body?: unknown
    ) => {
      if (!authSession || authSession.mode !== 'server') return;
      if (!navigator.onLine || authSession.offline) {
        enqueueOfflineSyncOp({ url, method, body });
        return;
      }
      try {
        const res = await fetch(url, {
          method,
          headers: {
            ...(body ? { 'Content-Type': 'application/json' } : {}),
            Authorization: `Bearer ${authSession.token}`
          },
          ...(body ? { body: JSON.stringify(body) } : {})
        });
        if (!res.ok && res.status >= 500) {
          enqueueOfflineSyncOp({ url, method, body });
          setMongoSynced(false);
        } else if (res.ok) {
          setMongoSynced(true);
        }
      } catch {
        enqueueOfflineSyncOp({ url, method, body });
        setMongoSynced(false);
      }
    },
    [authSession]
  );

  // Flush queued offline edits automatically when back online in server mode
  useEffect(() => {
    if (!isOnline || !authSession || authSession.mode !== 'server' || authSession.offline) {
      return;
    }
    if (loadOfflineSyncQueue().length === 0) return;
    void flushOfflineSyncQueue(authSession.token).then((res) => {
      if (res.synced > 0) {
        setMongoSynced(res.remaining === 0);
        setStatusMessage(`Synced ${res.synced} offline change(s) to MongoDB.`);
      }
    });
  }, [isOnline, authSession]);

  // Auto-update Date and Recover From whenever the system calendar month changes
  useEffect(() => {
    const syncSystemMonth = () => {
      const current = getSystemMonthInfo();
      if (current.monthKey !== lastAutoMonthKeyRef.current) {
        lastAutoMonthKeyRef.current = current.monthKey;
        if (!selectedBlockId) {
          setForm((prev) => ({
            ...prev,
            isoDate: current.isoDate,
            recoverFrom: current.monthLabel
          }));
        }
      }
    };

    const intervalId = window.setInterval(syncSystemMonth, 60_000);
    window.addEventListener('focus', syncSystemMonth);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', syncSystemMonth);
    };
  }, [selectedBlockId]);

  // Hydrate shared company ledger & photos once authenticated
  useEffect(() => {
    if (!authSession) return;
    const session = authSession;
    let active = true;

    async function hydrate() {
      const localPhotos = await loadAllEmployeePhotos();
      if (active) setPhotos(localPhotos);

      try {
        const usersList = await listAuthorizedUsers(session);
        if (active) {
          setStaffCount(usersList.filter((u) => u.role === 'staff').length);
        }
      } catch {
        // Ignore user count refresh failure
      }

      if (session.mode !== 'server' || session.offline) {
        if (active) setMongoSynced(false);
        return;
      }

      if (loadOfflineSyncQueue().length > 0 && navigator.onLine) {
        await flushOfflineSyncQueue(session.token);
      }

      try {
        const authHeaders = { Authorization: `Bearer ${session.token}` };
        const ledgerRes = await fetch('/api/ledger', {
          headers: authHeaders,
          cache: 'no-store'
        });
        if (ledgerRes.status === 401) {
          if (active) {
            setMongoSynced(false);
            setAuthSession(null);
          }
          return;
        }
        if (!ledgerRes.ok) {
          if (active) setMongoSynced(false);
          return;
        }

        const data = (await ledgerRes.json()) as { workers?: Worker[]; blocks?: LedgerBlock[] };
        if (!active) return;

        if (Array.isArray(data.workers) && data.workers.length > 0 && Array.isArray(data.blocks)) {
          const normalized = normalizeLedgerData(data.workers, data.blocks);
          const hasOfficialRoster = normalized.workers.some((w) => /^W-(?:SVJB|JEIB)/.test(w.id));

          if (!hasOfficialRoster) {
            setWorkers(initialLedger.workers);
            setBlocks(initialLedger.blocks);
            if (initialLedger.workers[0]) {
              setSelectedWorkerId(initialLedger.workers[0].id);
            }
            if (session.user.role === 'admin') {
              await fetch('/api/ledger', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...authHeaders
                },
                body: JSON.stringify({
                  action: 'replace_all',
                  workers: initialLedger.workers,
                  blocks: initialLedger.blocks
                })
              });
            }
            setStatusMessage(
              `Loaded ${initialLedger.workers.length} SVJ & JAYAM employees with ₹0 opening balance.`
            );
            if (active) setMongoSynced(true);
          } else {
            const hasLegacy128 = normalized.workers.some(
              (w) => w.id === 'W-JEIB128' || w.id === 'W-JEIB129'
            );
            if (hasLegacy128) {
              const upgradedWorkers = normalized.workers.map((w) => {
                if (w.id === 'W-JEIB128') {
                  return {
                    ...w,
                    id: 'W-SVJB128',
                    companyId: 'SVJB128',
                    company: 'SVJ',
                    sheetName: w.sheetName.replace(/\(JAYAM\)/gi, '(SVJ)')
                  };
                }
                if (w.id === 'W-JEIB129') {
                  return {
                    ...w,
                    id: 'W-SVJB129',
                    companyId: 'SVJB129',
                    company: 'SVJ',
                    sheetName: w.sheetName.replace(/\(JAYAM\)/gi, '(SVJ)')
                  };
                }
                return w;
              });
              const upgradedBlocks = normalized.blocks.map((b) => {
                if (b.workerId === 'W-JEIB128') {
                  return { ...b, workerId: 'W-SVJB128', companyId: 'SVJB128', company: 'SVJ' };
                }
                if (b.workerId === 'W-JEIB129') {
                  return { ...b, workerId: 'W-SVJB129', companyId: 'SVJB129', company: 'SVJ' };
                }
                return b;
              });
              setWorkers(upgradedWorkers);
              setBlocks(upgradedBlocks);
              setSelectedWorkerId(upgradedWorkers[0].id);
              if (session.user.role === 'admin') {
                await fetch('/api/ledger', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    ...authHeaders
                  },
                  body: JSON.stringify({
                    action: 'replace_all',
                    workers: upgradedWorkers,
                    blocks: upgradedBlocks
                  })
                });
              }
            } else {
              setWorkers(normalized.workers);
              setBlocks(normalized.blocks);
              setSelectedWorkerId(normalized.workers[0].id);
            }
            if (active) setMongoSynced(true);
            setStatusMessage(
              `Synced ${normalized.workers.length} employees & ${normalized.blocks.length} entries from MongoDB.`
            );
          }
        } else {
          // Seed initial company dataset into MongoDB once so User 1 & User 2 share full company data
          await fetch('/api/ledger', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...authHeaders
            },
            body: JSON.stringify({
              action: 'replace_all',
              workers: initialLedger.workers,
              blocks: initialLedger.blocks
            })
          });
          if (active) setMongoSynced(true);
        }

        const photoRes = await fetch('/api/photos', {
          headers: authHeaders,
          cache: 'no-store'
        });
        if (photoRes.ok) {
          const pData = (await photoRes.json()) as { photos?: Record<string, string> };
          if (active && pData.photos) {
            const serverPhotos = pData.photos;
            setPhotos((prev) => ({ ...prev, ...serverPhotos }));
            for (const [k, v] of Object.entries(serverPhotos)) {
              if (k && v) {
                void saveEmployeePhoto(k, v).catch(() => {});
              }
            }
          }
        }
      } catch {
        // Fallback to localStorage & IndexedDB if offline
      }
    }

    void hydrate();
    return () => {
      active = false;
    };
  }, [authSession, initialLedger]);

  // Persist locally on every change
  useEffect(() => {
    persistLedger(workers, blocks);
  }, [workers, blocks]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_COMPANIES_KEY, JSON.stringify(customCompanies));
    } catch {
      // ignore storage errors
    }
  }, [customCompanies]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_ADVANCE_TYPES_KEY, JSON.stringify(customAdvanceTypes));
    } catch {
      // ignore storage errors
    }
  }, [customAdvanceTypes]);

  const statsMap = useMemo(() => buildWorkerStatsIndex(blocks), [blocks]);

  const companies = useMemo(() => {
    const base = ['SVJ', 'JAYAM'];
    const all = new Set<string>([
      ...base,
      ...customCompanies,
      ...workers.map((w) => normalizeCompanyCode(w.company)).filter(Boolean)
    ]);
    return Array.from(all);
  }, [workers, customCompanies]);

  const advanceTypes = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of [
      ...ADVANCE_TYPES,
      ...customAdvanceTypes,
      ...blocks.map((b) => b.advanceName)
    ]) {
      const clean = String(item ?? '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(clean);
      }
    }
    return list;
  }, [customAdvanceTypes, blocks]);

  const maxRefNo = useMemo(
    () => workers.reduce((max, w) => Math.max(max, w.refNo), 0),
    [workers]
  );

  const filteredWorkers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workers.filter((w) => {
      if (companyFilter !== 'ALL' && w.company !== companyFilter) return false;
      const st = statsMap.get(w.id) ?? EMPTY_WORKER_STATS;
      if (statusFilter === 'DUE' && st.totalDue <= 0) return false;
      if (statusFilter === 'CLEARED' && st.totalDue > 0) return false;
      if (q) {
        const matchWorker =
          w.name.toLowerCase().includes(q) ||
          (w.companyId && w.companyId.toLowerCase().includes(q)) ||
          String(w.refNo).includes(q) ||
          w.company.toLowerCase().includes(q);
        const matchBlock = st.blocks.some(
          (b) =>
            b.remarks.toLowerCase().includes(q) ||
            b.advanceName.toLowerCase().includes(q)
        );
        if (!matchWorker && !matchBlock) return false;
      }
      return true;
    });
  }, [workers, statsMap, companyFilter, statusFilter, searchQuery]);

  const filteredWorkerIdSet = useMemo(
    () => new Set(filteredWorkers.map((w) => w.id)),
    [filteredWorkers]
  );

  const activeWorker = useMemo(() => {
    if (filteredWorkerIdSet.has(selectedWorkerId)) {
      return workers.find((w) => w.id === selectedWorkerId);
    }
    return filteredWorkers[0];
  }, [filteredWorkerIdSet, filteredWorkers, selectedWorkerId, workers]);

  const activeWorkerId = activeWorker?.id ?? '';
  const activeStats = activeWorkerId
    ? statsMap.get(activeWorkerId) ?? EMPTY_WORKER_STATS
    : EMPTY_WORKER_STATS;

  const displayStats = isNewMode ? EMPTY_WORKER_STATS : activeStats;

  useEffect(() => {
    if (isNewMode) {
      setForm((prev) => ({ ...prev, slNo: 1 }));
    } else if (!selectedBlockId) {
      setForm((prev) => ({ ...prev, slNo: activeStats.blocks.length + 1 }));
    }
  }, [isNewMode, activeStats.blocks.length, selectedBlockId]);

  const tableRows = useMemo(() => {
    if (viewMode === 'SINGLE') {
      return isNewMode ? [] : activeStats.blocks;
    }
    return blocks.filter((b) => filteredWorkerIdSet.has(b.workerId));
  }, [viewMode, isNewMode, activeStats.blocks, blocks, filteredWorkerIdSet]);

  const filteredBlocksCount = useMemo(
    () => blocks.filter((b) => filteredWorkerIdSet.has(b.workerId)).length,
    [blocks, filteredWorkerIdSet]
  );

  if (!authSession) {
    keyActionRef.current = () => {};
    return (
      <LoginScreen
        onAuthenticated={(session) => {
          setAuthSession(session);
          setIsNewMode(false);
          setSelectedBlockId(null);
          setVoucherBlockId(null);
          const sys = getSystemMonthInfo();
          setForm((prev) => ({
            ...prev,
            isoDate: sys.isoDate,
            recoverFrom: sys.monthLabel
          }));
        }}
      />
    );
  }

  const isAdmin = authSession.user.role === 'admin';

  const handleResetFilters = () => {
    setCompanyFilter('ALL');
    setStatusFilter('ALL');
    setSearchQuery('');
    setIsNewMode(false);
    setIsAddingOrg(false);
    setNewOrgInput('');
    setIsEditingWorkerName(false);
    setEditedWorkerName('');
    setIsEditingWorkerId(false);
    setEditedWorkerCompanyId('');
    setNewWorkerName('');
    setNewWorkerCompanyId('');
    setStagedNewPhoto(undefined);
    setSelectedBlockId(null);
    const sys = getSystemMonthInfo();
    setForm({
      ...createDefaultForm(),
      isoDate: sys.isoDate,
      recoverFrom: sys.monthLabel,
      slNo: activeStats.blocks.length + 1
    });
    setStatusMessage('Filters reset.');
  };

  const handleSelectWorker = (workerId: string) => {
    const sys = getSystemMonthInfo();
    const workerBlocks = statsMap.get(workerId)?.blocks ?? [];
    setIsNewMode(false);
    setIsEditingWorkerName(false);
    setEditedWorkerName('');
    setIsEditingWorkerId(false);
    setEditedWorkerCompanyId('');
    setNewWorkerName('');
    setNewWorkerCompanyId('');
    setStagedNewPhoto(undefined);
    setSelectedWorkerId(workerId);
    setSelectedBlockId(null);
    setVoucherBlockId(null);
    setForm({
      ...createDefaultForm(),
      slNo: workerBlocks.length + 1,
      isoDate: sys.isoDate,
      recoverFrom: sys.monthLabel,
      amount: '',
      interest: '0.00',
      instlAmount: '',
      deductedFromSalary: '0.00',
      noRecovery: false,
      remarks: ''
    });
    const chosen = workers.find((w) => w.id === workerId);
    if (chosen) {
      setStatusMessage(
        `Opened ${chosen.name} (${chosen.companyId}) — click View Voucher or enter amount & click Save.`
      );
    }
  };

  const handleClearSelectedRowForNewEntry = () => {
    const sys = getSystemMonthInfo();
    setSelectedBlockId(null);
    setForm({
      ...createDefaultForm(),
      slNo: activeStats.blocks.length + 1,
      isoDate: sys.isoDate,
      recoverFrom: sys.monthLabel,
      amount: '',
      interest: '0.00',
      instlAmount: '',
      deductedFromSalary: '0.00',
      noRecovery: false,
      remarks: ''
    });
    if (activeWorker) {
      setStatusMessage(
        `Ready to add another advance amount for ${activeWorker.name} — enter Amount and click Save.`
      );
    }
  };

  const handleSelectRow = (b: LedgerBlock) => {
    setVoucherBlockId(b.blockId);
    if (!isAdmin) {
      if (viewMode === 'MULTI') {
        setSelectedWorkerId(b.workerId);
      }
      setStatusMessage(
        `Selected ${b.workerName} (${b.advanceName}) — click "View Voucher" to inspect/print voucher.`
      );
      return;
    }
    if (selectedBlockId === b.blockId) {
      handleClearSelectedRowForNewEntry();
      return;
    }
    setIsNewMode(false);
    setIsEditingWorkerName(false);
    setEditedWorkerName('');
    setIsEditingWorkerId(false);
    setEditedWorkerCompanyId('');
    setNewWorkerName('');
    setNewWorkerCompanyId('');
    setStagedNewPhoto(undefined);
    setSelectedBlockId(b.blockId);
    if (viewMode === 'MULTI') {
      setSelectedWorkerId(b.workerId);
    }
    setForm({
      slNo: b.slNo,
      advanceName: b.advanceName,
      isoDate: b.isoDate,
      amount: b.amount.toFixed(2),
      interest: b.interest.toFixed(2),
      instlAmount: b.emi > 0 ? b.emi.toFixed(2) : '',
      deductedFromSalary: b.deductedFromSalary.toFixed(2),
      recoverFrom: b.monthLabel,
      noRecovery: b.noRecovery,
      remarks: b.remarks
    });
    setStatusMessage(
      `Editing Sl. No. ${b.slNo} (${b.workerName}) — set Monthly Deduction or click "-1 Mo" / Save, or click "+ Add Amt" to add a new advance.`
    );
  };

  const syncBlockToMongo = (method: 'POST' | 'PATCH', block: LedgerBlock) => {
    void sendWithOfflineQueue('/api/ledger', method, { block });
  };

  const handleEnterNewMode = () => {
    const sys = getSystemMonthInfo();
    const defaultComp = companyFilter !== 'ALL' ? companyFilter : 'SVJ';
    setIsNewMode(true);
    setIsAddingOrg(false);
    setNewOrgInput('');
    setIsEditingWorkerName(false);
    setEditedWorkerName('');
    setIsEditingWorkerId(false);
    setEditedWorkerCompanyId('');
    setNewWorkerName('');
    setNewWorkerCompany(defaultComp);
    setNewWorkerCompanyId(formatCompanyId(defaultComp, maxRefNo + 1));
    setStagedNewPhoto(undefined);
    setSelectedBlockId(null);
    setViewMode('SINGLE');
    setForm({
      ...createDefaultForm(),
      slNo: 1,
      isoDate: sys.isoDate,
      recoverFrom: sys.monthLabel,
      amount: '',
      interest: '0.00',
      instlAmount: '',
      deductedFromSalary: '0.00',
      noRecovery: false,
      remarks: ''
    });
    setStatusMessage(
      'New Employee mode — enter Company ID, Name & Total Advance Amount, or click ▼ to pick an existing employee.'
    );
  };

  const handleConfirmNewOrg = () => {
    const cleanOrg = normalizeCompanyCode(newOrgInput);
    if (!cleanOrg) {
      setStatusMessage('Enter a new organization code or name (e.g. APEX).');
      return;
    }
    setCustomCompanies((prev) => (prev.includes(cleanOrg) ? prev : [...prev, cleanOrg]));
    setNewWorkerCompany(cleanOrg);
    setNewWorkerCompanyId(formatCompanyId(cleanOrg, maxRefNo + 1));
    setIsAddingOrg(false);
    setNewOrgInput('');
    setStatusMessage(`Added organization "${cleanOrg}".`);
  };

  const buildLedgerBlockForWorker = (worker: Worker, slNo: number): LedgerBlock | null => {
    const amountVal = parseFloat(form.amount);
    if (!amountVal || amountVal <= 0) return null;

    const sys = getSystemMonthInfo();
    const interestVal = isAdmin ? parseFloat(form.interest) || 0 : 0;
    const instlVal = isAdmin ? parseFloat(form.instlAmount) || 0 : 0;
    const isoDate = form.isoDate || sys.isoDate;
    const [yyyy, mm, dd] = isoDate.split('-');
    const monthKey = `${yyyy}-${mm}`;
    const computedMonthLabel = formatMonthLabelFromIso(isoDate);

    const nowIso = new Date().toISOString();
    return {
      blockId: `BLK-${Date.now()}`,
      workerId: worker.id,
      companyId: formatCompanyId(worker.company, worker.refNo, worker.companyId),
      workerName: worker.name,
      refNo: worker.refNo,
      company: worker.company,
      sheetName: worker.sheetName,
      slNo,
      advanceName: form.advanceName,
      date: `${dd}/${mm}/${yyyy}`,
      isoDate,
      monthKey,
      monthLabel: form.recoverFrom || computedMonthLabel,
      amount: amountVal,
      interest: interestVal,
      emi: instlVal,
      installments:
        instlVal > 0 ? Math.max(1, Math.ceil((amountVal + interestVal) / instlVal)) : 1,
      recovered: 0,
      deductedFromSalary: 0,
      directReceipts: 0,
      noRecovery: isAdmin ? form.noRecovery : false,
      remarks: form.remarks.trim() || 'Added via Advance Tracker',
      enteredByName: authSession.user.name,
      enteredByEmail: authSession.user.email,
      enteredByRole: authSession.user.role,
      enteredAt: nowIso,
      updatedByName: authSession.user.name,
      updatedByEmail: authSession.user.email,
      updatedByRole: authSession.user.role,
      updatedAt: nowIso
    };
  };

  const handleApplyMonthlyDeduction = () => {
    if (!isAdmin || !selectedBlockId) return;
    const target = blocks.find((b) => b.blockId === selectedBlockId);
    if (!target) return;

    const monthlyAmt = parseFloat(form.instlAmount) || target.emi;
    if (!monthlyAmt || monthlyAmt <= 0) {
      setStatusMessage(
        'Enter a Monthly Deduction amount (e.g. 6000) first, then click -1 Mo.'
      );
      return;
    }

    const amt = parseFloat(form.amount) || target.amount;
    const intAmt = parseFloat(form.interest) || 0;
    const totalPayable = amt + intAmt;
    const currentDeducted = parseFloat(form.deductedFromSalary) || target.deductedFromSalary;
    const maxSalaryDed = Math.max(0, totalPayable - target.directReceipts);
    const nextDeducted = Math.min(maxSalaryDed, currentDeducted + monthlyAmt);
    const nextRecovered = Math.min(totalPayable, nextDeducted + target.directReceipts);
    const nowIso = new Date().toISOString();

    const updatedBlock: LedgerBlock = {
      ...target,
      advanceName: form.advanceName,
      isoDate: form.isoDate,
      amount: amt,
      interest: intAmt,
      emi: monthlyAmt,
      installments: Math.max(1, Math.ceil(totalPayable / monthlyAmt)),
      deductedFromSalary: nextDeducted,
      recovered: nextRecovered,
      monthLabel: form.recoverFrom || target.monthLabel,
      noRecovery: form.noRecovery,
      remarks: form.remarks,
      updatedByName: authSession.user.name,
      updatedByEmail: authSession.user.email,
      updatedByRole: authSession.user.role,
      updatedAt: nowIso
    };

    setBlocks((prev) =>
      prev.map((b) => (b.blockId === selectedBlockId ? updatedBlock : b))
    );
    setWorkers((prev) =>
      prev.map((w) =>
        w.id === target.workerId
          ? {
              ...w,
              updatedByName: authSession.user.name,
              updatedByEmail: authSession.user.email,
              updatedByRole: authSession.user.role,
              updatedAt: nowIso
            }
          : w
      )
    );
    setForm((prev) => ({
      ...prev,
      instlAmount: monthlyAmt.toFixed(2),
      deductedFromSalary: nextDeducted.toFixed(2)
    }));
    void syncBlockToMongo('PATCH', updatedBlock);
    setStatusMessage(
      `Applied ₹${formatMoney(monthlyAmt)} monthly deduction for ${target.workerName} (Balance Due: ₹${formatMoney(Math.max(0, totalPayable - nextRecovered))}).`
    );
  };

  const handleSaveEntryOrNewEmployee = async () => {
    const sys = getSystemMonthInfo();

    // Case 1: Saving a brand new employee (allowed for both Admin and Staff User)
    if (isNewMode) {
      const cleanName = newWorkerName.trim().toUpperCase();
      if (!cleanName) {
        setStatusMessage(
          'Please type the new employee name, or click ▼ to select an existing employee.'
        );
        return;
      }

      const nextRef = maxRefNo + 1;
      const company = normalizeCompanyCode(newWorkerCompany || 'SVJ');
      const companyId = formatCompanyId(company, nextRef, newWorkerCompanyId);
      const nowIso = new Date().toISOString();
      const newWorker: Worker = {
        id: `W-${Date.now()}`,
        companyId,
        refNo: nextRef,
        name: cleanName,
        company,
        sheetName: `Sheet-${String(nextRef).padStart(2, '0')} (${company})`,
        createdByName: authSession.user.name,
        createdByEmail: authSession.user.email,
        createdByRole: authSession.user.role,
        createdAt: nowIso,
        updatedByName: authSession.user.name,
        updatedByEmail: authSession.user.email,
        updatedByRole: authSession.user.role,
        updatedAt: nowIso
      };

      const initialBlock = buildLedgerBlockForWorker(newWorker, 1);

      setWorkers((prev) => [...prev, newWorker]);
      if (initialBlock) {
        setBlocks((prev) => [initialBlock, ...prev]);
      }

      if (stagedNewPhoto) {
        const cleanCid = newWorker.companyId.trim().toUpperCase();
        await Promise.all([
          saveEmployeePhoto(newWorker.id, stagedNewPhoto),
          saveEmployeePhoto(`name:${newWorker.name}`, stagedNewPhoto),
          ...(cleanCid ? [saveEmployeePhoto(`cid:${cleanCid}`, stagedNewPhoto)] : [])
        ]);
        setPhotos((prev) => ({
          ...prev,
          [newWorker.id]: stagedNewPhoto,
          [`name:${newWorker.name}`]: stagedNewPhoto,
          ...(cleanCid ? { [`cid:${cleanCid}`]: stagedNewPhoto } : {})
        }));
        void sendWithOfflineQueue('/api/photos', 'PUT', {
          workerId: newWorker.id,
          workerName: newWorker.name,
          companyId: cleanCid,
          dataUrl: stagedNewPhoto
        });
      }

      void sendWithOfflineQueue('/api/ledger', 'POST', {
        action: 'create_worker',
        worker: newWorker,
        ...(initialBlock ? { block: initialBlock } : {})
      });

      if (companyFilter !== 'ALL' && companyFilter !== newWorker.company) {
        setCompanyFilter(newWorker.company);
      }
      if (statusFilter !== 'ALL') {
        setStatusFilter('ALL');
      }
      if (searchQuery.trim()) {
        setSearchQuery('');
      }

      setIsNewMode(false);
      setNewWorkerName('');
      setNewWorkerCompanyId('');
      setStagedNewPhoto(undefined);
      setSelectedWorkerId(newWorker.id);
      setSelectedBlockId(null);
      setForm({
        ...createDefaultForm(),
        slNo: initialBlock ? 2 : 1,
        isoDate: sys.isoDate,
        recoverFrom: sys.monthLabel
      });

      if (initialBlock) {
        setVoucherBlockId(initialBlock.blockId);
        setVoucherOpen(true);
      }

      setStatusMessage(
        initialBlock
          ? `Created ${newWorker.name} (${newWorker.companyId}) with ₹${formatMoney(initialBlock.amount)} advance & generated Advance Voucher.`
          : `Created new employee ${newWorker.name} (${newWorker.companyId}).`
      );
      return;
    }

    // Case 2: Updating an existing ledger row (Admin only)
    if (selectedBlockId) {
      if (!isAdmin) {
        setStatusMessage('Only Admin can modify monthly salary deductions or edit rows.');
        return;
      }
      const amountVal = parseFloat(form.amount);
      const nowIso = new Date().toISOString();
      let updatedBlock: LedgerBlock | null = null;
      setBlocks((prev) =>
        prev.map((b) => {
          if (b.blockId !== selectedBlockId) return b;
          const amt = amountVal > 0 ? amountVal : b.amount;
          const intAmt = parseFloat(form.interest) || 0;
          const totalPayable = amt + intAmt;
          const instl = Math.max(0, parseFloat(form.instlAmount) || 0);
          const salaryDed = Math.min(
            totalPayable,
            Math.max(0, parseFloat(form.deductedFromSalary) || 0)
          );
          const recovered = Math.min(totalPayable, salaryDed + b.directReceipts);
          updatedBlock = {
            ...b,
            advanceName: form.advanceName,
            isoDate: form.isoDate,
            amount: amt,
            interest: intAmt,
            emi: instl,
            deductedFromSalary: salaryDed,
            recovered,
            monthLabel: form.recoverFrom || b.monthLabel,
            noRecovery: form.noRecovery,
            remarks: form.remarks,
            installments: instl > 0 ? Math.max(1, Math.ceil(totalPayable / instl)) : 1,
            updatedByName: authSession.user.name,
            updatedByEmail: authSession.user.email,
            updatedByRole: authSession.user.role,
            updatedAt: nowIso
          };
          return updatedBlock;
        })
      );
      if (updatedBlock) {
        const savedBlock: LedgerBlock = updatedBlock;
        setWorkers((prev) =>
          prev.map((w) =>
            w.id === savedBlock.workerId
              ? {
                  ...w,
                  updatedByName: authSession.user.name,
                  updatedByEmail: authSession.user.email,
                  updatedByRole: authSession.user.role,
                  updatedAt: nowIso
                }
              : w
          )
        );
        void syncBlockToMongo('PATCH', savedBlock);
      }
      setStatusMessage('Saved monthly deduction & ledger changes.');
      return;
    }

    // Case 3: Adding a new advance entry for the selected existing employee
    if (!activeWorker) {
      setStatusMessage('Please select an employee first.');
      return;
    }

    const newBlock = buildLedgerBlockForWorker(activeWorker, activeStats.blocks.length + 1);
    if (!newBlock) {
      setStatusMessage('Enter an Amount first, then click Save.');
      return;
    }

    const entryNow = new Date().toISOString();
    setBlocks((prev) => [newBlock, ...prev]);
    setWorkers((prev) =>
      prev.map((w) =>
        w.id === activeWorker.id
          ? {
              ...w,
              ...(w.createdByName
                ? {}
                : {
                    createdByName: authSession.user.name,
                    createdByEmail: authSession.user.email,
                    createdByRole: authSession.user.role,
                    createdAt: entryNow
                  }),
              updatedByName: authSession.user.name,
              updatedByEmail: authSession.user.email,
              updatedByRole: authSession.user.role,
              updatedAt: entryNow
            }
          : w
      )
    );
    setSelectedBlockId(null);
    void syncBlockToMongo('POST', newBlock);

    setVoucherBlockId(newBlock.blockId);
    setVoucherOpen(true);

    setForm({
      ...createDefaultForm(),
      slNo: activeStats.blocks.length + 2,
      isoDate: newBlock.isoDate,
      recoverFrom: newBlock.monthLabel
    });
    setStatusMessage(
      `Saved ₹${formatMoney(newBlock.amount)} (${newBlock.advanceName}) for ${activeWorker.name} & updated Advance Voucher (Previous vs Present).`
    );
  };

  const handleDeleteSelected = () => {
    if (!isAdmin) {
      setStatusMessage('Only Admin can delete ledger entries.');
      return;
    }
    if (!selectedBlockId) {
      setStatusMessage('Click any row in the ledger table first, then click Delete.');
      return;
    }
    const target = blocks.find((b) => b.blockId === selectedBlockId);
    if (!target) return;
    setBlocks((prev) => prev.filter((b) => b.blockId !== selectedBlockId));
    setSelectedBlockId(null);
    setForm({ ...createDefaultForm(), slNo: Math.max(1, activeStats.blocks.length) });
    void sendWithOfflineQueue(
      `/api/ledger?blockId=${encodeURIComponent(target.blockId)}`,
      'DELETE'
    );
    setStatusMessage(`Deleted entry for ${target.workerName}.`);
  };

  const handleUploadPhoto = async (file: File) => {
    try {
      const compressed = await compressImageFile(file, 256);
      if (isNewMode) {
        setStagedNewPhoto(compressed);
        setStatusMessage('Photo attached for new employee — click Save to create employee.');
        return;
      }
      if (!activeWorker) return;

      const cleanName = activeWorker.name.trim().toUpperCase();
      const cleanCid = activeWorker.companyId.trim().toUpperCase();
      await Promise.all([
        saveEmployeePhoto(activeWorker.id, compressed),
        ...(cleanName ? [saveEmployeePhoto(`name:${cleanName}`, compressed)] : []),
        ...(cleanCid ? [saveEmployeePhoto(`cid:${cleanCid}`, compressed)] : [])
      ]);

      setPhotos((prev) => ({
        ...prev,
        [activeWorker.id]: compressed,
        ...(cleanName ? { [`name:${cleanName}`]: compressed } : {}),
        ...(cleanCid ? { [`cid:${cleanCid}`]: compressed } : {})
      }));

      const payload = {
        workerId: activeWorker.id,
        workerName: cleanName,
        companyId: cleanCid,
        dataUrl: compressed
      };

      if (authSession.mode === 'server' && navigator.onLine && !authSession.offline) {
        try {
          const res = await fetch('/api/photos', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authSession.token}`
            },
            body: JSON.stringify(payload)
          });
          if (res.ok) {
            setMongoSynced(true);
            setStatusMessage(`Saved & synced photo for ${activeWorker.name} to MongoDB.`);
            return;
          }
          if (res.status >= 500) {
            enqueueOfflineSyncOp({ url: '/api/photos', method: 'PUT', body: payload });
            setMongoSynced(false);
            setStatusMessage(
              `Saved photo locally for ${activeWorker.name} (queued to sync with MongoDB).`
            );
            return;
          }
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          setStatusMessage(
            errData.error
              ? `Photo saved locally, but MongoDB sync returned: ${errData.error}`
              : `Photo saved locally, but MongoDB sync failed (${res.status}).`
          );
          return;
        } catch {
          enqueueOfflineSyncOp({ url: '/api/photos', method: 'PUT', body: payload });
          setMongoSynced(false);
          setStatusMessage(
            `Saved photo locally for ${activeWorker.name} (will sync when online).`
          );
          return;
        }
      }

      void sendWithOfflineQueue('/api/photos', 'PUT', payload);
      setStatusMessage(`Saved photo for ${activeWorker.name}.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to process photo.');
    }
  };

  const handleRemovePhoto = async () => {
    if (isNewMode) {
      setStagedNewPhoto(undefined);
      setStatusMessage('Cleared staged photo.');
      return;
    }
    if (!activeWorker) return;
    const cleanName = activeWorker.name.trim().toUpperCase();
    const cleanCid = activeWorker.companyId.trim().toUpperCase();
    await Promise.all([
      deleteEmployeePhoto(activeWorker.id).catch(() => {}),
      deleteEmployeePhoto(`name:${activeWorker.name}`).catch(() => {}),
      ...(cleanName ? [deleteEmployeePhoto(`name:${cleanName}`).catch(() => {})] : []),
      ...(cleanCid ? [deleteEmployeePhoto(`cid:${cleanCid}`).catch(() => {})] : [])
    ]);
    void sendWithOfflineQueue(
      `/api/photos?workerId=${encodeURIComponent(activeWorker.id)}&workerName=${encodeURIComponent(cleanName)}&companyId=${encodeURIComponent(cleanCid)}`,
      'DELETE'
    );
    setPhotos((prev) => {
      const next = { ...prev };
      delete next[activeWorker.id];
      delete next[`name:${activeWorker.name}`];
      if (cleanName) delete next[`name:${cleanName}`];
      if (cleanCid) delete next[`cid:${cleanCid}`];
      return next;
    });
    setStatusMessage(`Removed photo for ${activeWorker.name}.`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const imported = await importLedgerSpreadsheet(file, workers, blocks, {
        name: authSession.user.name,
        email: authSession.user.email,
        role: authSession.user.role
      });
      setWorkers(imported.workers);
      setBlocks(imported.blocks);
      setIsNewMode(false);
      setIsAddingOrg(false);
      setNewOrgInput('');
      setNewWorkerName('');
      setStagedNewPhoto(undefined);
      const activeCompanyStillMatches =
        companyFilter !== 'ALL' &&
        imported.workers.some((w) => w.company === companyFilter);
      const nextFilter = activeCompanyStillMatches ? companyFilter : 'ALL';
      setCompanyFilter(nextFilter);
      const firstMatch =
        nextFilter !== 'ALL'
          ? imported.workers.find((w) => w.company === nextFilter)
          : imported.workers[0];
      if (firstMatch) {
        setSelectedWorkerId(firstMatch.id);
      }
      setSelectedBlockId(null);
      setStatusFilter('ALL');
      setSearchQuery('');
      void sendWithOfflineQueue('/api/ledger', 'POST', {
        action: 'replace_all',
        workers: imported.workers,
        blocks: imported.blocks
      });
      setStatusMessage(
        `Merged "${file.name}": ${imported.updatedCount} updated, ${imported.addedCount} added (Total ${imported.workers.length} employees).`
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to load spreadsheet.');
    }
  };

  const handleCloseReset = () => {
    setCompanyFilter('ALL');
    setStatusFilter('ALL');
    setSearchQuery('');
    setViewMode('SINGLE');
    setActiveTab('ADVANCE');
    setIsNewMode(false);
    setIsAddingOrg(false);
    setNewOrgInput('');
    setIsEditingWorkerName(false);
    setEditedWorkerName('');
    setIsEditingWorkerId(false);
    setEditedWorkerCompanyId('');
    setNewWorkerName('');
    setStagedNewPhoto(undefined);
    setSelectedBlockId(null);
    setForm(createDefaultForm());
    if (workers[0]) setSelectedWorkerId(workers[0].id);
    setStatusMessage('Workspace reset to default view.');
  };

  const handleStartEditWorkerName = () => {
    if (!isAdmin || !activeWorker || isNewMode) return;
    setIsEditingWorkerId(false);
    setEditedWorkerCompanyId('');
    setEditedWorkerName(activeWorker.name);
    setIsEditingWorkerName(true);
    setStatusMessage(`Editing name for ${activeWorker.companyId}.`);
  };

  const handleStartEditWorkerId = () => {
    if (!isAdmin || !activeWorker || isNewMode) return;
    setIsEditingWorkerName(false);
    setEditedWorkerName('');
    setEditedWorkerCompanyId(activeWorker.companyId);
    setIsEditingWorkerId(true);
    setStatusMessage(`Editing Company ID for ${activeWorker.name}.`);
  };

  const handleSaveWorkerId = () => {
    if (!isAdmin || !activeWorker) return;
    const cleanCompanyId = editedWorkerCompanyId.trim().toUpperCase();
    if (!cleanCompanyId) {
      setStatusMessage('Employee Company ID cannot be empty.');
      return;
    }
    if (cleanCompanyId === activeWorker.companyId) {
      setIsEditingWorkerId(false);
      setEditedWorkerCompanyId('');
      return;
    }
    const duplicate = workers.find(
      (w) => w.id !== activeWorker.id && w.companyId.trim().toUpperCase() === cleanCompanyId
    );
    if (duplicate) {
      setStatusMessage(
        `Cannot save: Company ID ${cleanCompanyId} is already assigned to ${duplicate.name}.`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    setWorkers((prev) =>
      prev.map((w) =>
        w.id === activeWorker.id
          ? {
              ...w,
              companyId: cleanCompanyId,
              updatedByName: authSession.user.name,
              updatedByEmail: authSession.user.email,
              updatedByRole: authSession.user.role,
              updatedAt: nowIso
            }
          : w
      )
    );
    setBlocks((prev) =>
      prev.map((b) =>
        b.workerId === activeWorker.id
          ? {
              ...b,
              companyId: cleanCompanyId,
              updatedByName: authSession.user.name,
              updatedByEmail: authSession.user.email,
              updatedByRole: authSession.user.role,
              updatedAt: nowIso
            }
          : b
      )
    );

    const existingPhoto = resolveWorkerPhoto(photos, activeWorker);
    if (existingPhoto) {
      const oldCid = activeWorker.companyId.trim().toUpperCase();
      void saveEmployeePhoto(`cid:${cleanCompanyId}`, existingPhoto).catch(() => {});
      const otherWithOldCid = workers.some(
        (w) => w.id !== activeWorker.id && w.companyId.trim().toUpperCase() === oldCid
      );
      if (!otherWithOldCid && oldCid) {
        void deleteEmployeePhoto(`cid:${oldCid}`).catch(() => {});
      }
      setPhotos((prev) => {
        const next = { ...prev, [`cid:${cleanCompanyId}`]: existingPhoto };
        if (!otherWithOldCid && oldCid) delete next[`cid:${oldCid}`];
        return next;
      });
      void sendWithOfflineQueue('/api/photos', 'PUT', {
        workerId: activeWorker.id,
        workerName: activeWorker.name,
        companyId: cleanCompanyId,
        dataUrl: existingPhoto
      });
    }

    void sendWithOfflineQueue('/api/ledger', 'POST', {
      action: 'update_worker_company_id',
      workerId: activeWorker.id,
      companyId: cleanCompanyId
    });

    setIsEditingWorkerId(false);
    setEditedWorkerCompanyId('');
    setStatusMessage(
      `Updated Company ID for ${activeWorker.name} to ${cleanCompanyId}.`
    );
  };

  const handleSaveWorkerName = async () => {
    if (!isAdmin || !activeWorker) return;
    const cleanName = editedWorkerName.trim().toUpperCase();
    if (!cleanName) {
      setStatusMessage('Employee name cannot be empty.');
      return;
    }
    const oldName = activeWorker.name;
    if (cleanName === oldName) {
      setIsEditingWorkerName(false);
      setEditedWorkerName('');
      return;
    }

    const nowIso = new Date().toISOString();
    setWorkers((prev) =>
      prev.map((w) =>
        w.id === activeWorker.id
          ? {
              ...w,
              name: cleanName,
              updatedByName: authSession.user.name,
              updatedByEmail: authSession.user.email,
              updatedByRole: authSession.user.role,
              updatedAt: nowIso
            }
          : w
      )
    );
    setBlocks((prev) =>
      prev.map((b) =>
        b.workerId === activeWorker.id
          ? {
              ...b,
              workerName: cleanName,
              updatedByName: authSession.user.name,
              updatedByEmail: authSession.user.email,
              updatedByRole: authSession.user.role,
              updatedAt: nowIso
            }
          : b
      )
    );

    const existingPhoto = resolveWorkerPhoto(photos, activeWorker);
    if (existingPhoto) {
      const cleanCid = activeWorker.companyId.trim().toUpperCase();
      await Promise.all([
        saveEmployeePhoto(activeWorker.id, existingPhoto),
        saveEmployeePhoto(`name:${cleanName}`, existingPhoto),
        deleteEmployeePhoto(`name:${oldName}`).catch(() => {})
      ]);
      setPhotos((prev) => {
        const next = {
          ...prev,
          [activeWorker.id]: existingPhoto,
          [`name:${cleanName}`]: existingPhoto
        };
        delete next[`name:${oldName}`];
        return next;
      });
      void sendWithOfflineQueue('/api/photos', 'PUT', {
        workerId: activeWorker.id,
        workerName: cleanName,
        companyId: cleanCid,
        dataUrl: existingPhoto
      });
    }

    void sendWithOfflineQueue('/api/ledger', 'POST', {
      action: 'update_worker_name',
      workerId: activeWorker.id,
      name: cleanName
    });

    setIsEditingWorkerName(false);
    setEditedWorkerName('');
    setStatusMessage(
      `Updated employee name to ${cleanName} (Company ID: ${activeWorker.companyId}).`
    );
  };

  const handleRequestDeleteWorker = (worker: Worker) => {
    if (!isAdmin || isNewMode) return;
    setDeleteWorkerTarget(worker);
  };

  const handleConfirmDeleteWorker = async () => {
    if (!isAdmin || !deleteWorkerTarget || isDeletingWorker) return;
    const target = deleteWorkerTarget;
    setIsDeletingWorker(true);

    try {
      const remainingWorkers = workers.filter((w) => w.id !== target.id);
      const removedBlocksCount = blocks.filter((b) => b.workerId === target.id).length;
      const nextFilteredWorker =
        filteredWorkers.find((w) => w.id !== target.id) ?? remainingWorkers[0];
      const nextSelectedId = nextFilteredWorker?.id ?? '';

      setWorkers(remainingWorkers);
      setBlocks((prev) => prev.filter((b) => b.workerId !== target.id));
      setSelectedWorkerId(nextSelectedId);
      setSelectedBlockId(null);
      setVoucherBlockId(null);
      setVoucherOpen(false);
      setIsEditingWorkerName(false);
      setEditedWorkerName('');
      setIsEditingWorkerId(false);
      setEditedWorkerCompanyId('');

      const targetNameUpper = target.name.trim().toUpperCase();
      const targetCidUpper = target.companyId.trim().toUpperCase();
      const hasOtherSameName = remainingWorkers.some(
        (w) => w.name.trim().toUpperCase() === targetNameUpper
      );
      const hasOtherSameCid = remainingWorkers.some(
        (w) => w.companyId.trim().toUpperCase() === targetCidUpper
      );

      await Promise.all([
        deleteEmployeePhoto(target.id).catch(() => {}),
        ...(!hasOtherSameName
          ? [
              deleteEmployeePhoto(`name:${target.name}`).catch(() => {}),
              deleteEmployeePhoto(`name:${targetNameUpper}`).catch(() => {})
            ]
          : []),
        ...(!hasOtherSameCid ? [deleteEmployeePhoto(`cid:${targetCidUpper}`).catch(() => {})] : [])
      ]);

      setPhotos((prev) => {
        const next = { ...prev };
        delete next[target.id];
        if (!hasOtherSameName) {
          delete next[`name:${target.name}`];
          delete next[`name:${targetNameUpper}`];
        }
        if (!hasOtherSameCid) {
          delete next[`cid:${targetCidUpper}`];
        }
        return next;
      });

      const sys = getSystemMonthInfo();
      const nextWorkerBlocks = nextSelectedId
        ? blocks.filter((b) => b.workerId === nextSelectedId).length
        : 0;
      setForm({
        ...createDefaultForm(),
        slNo: nextWorkerBlocks + 1,
        isoDate: sys.isoDate,
        recoverFrom: sys.monthLabel
      });

      const deleteUrl = `/api/ledger?workerId=${encodeURIComponent(target.id)}`;
      if (authSession.mode === 'server' && navigator.onLine && !authSession.offline) {
        try {
          const res = await fetch(deleteUrl, {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${authSession.token}`
            }
          });
          if (res.ok) {
            setMongoSynced(true);
            setStatusMessage(
              `Deleted employee ${target.name} (${target.companyId}) and ${removedBlocksCount} ledger block(s) from workspace & MongoDB.`
            );
          } else if (res.status >= 500) {
            enqueueOfflineSyncOp({ url: deleteUrl, method: 'DELETE' });
            setMongoSynced(false);
            setStatusMessage(
              `Deleted employee ${target.name} locally (queued for MongoDB sync).`
            );
          } else {
            const errData = (await res.json().catch(() => ({}))) as { error?: string };
            setStatusMessage(
              errData.error || `Deleted locally, but database returned ${res.status}.`
            );
          }
        } catch {
          enqueueOfflineSyncOp({ url: deleteUrl, method: 'DELETE' });
          setMongoSynced(false);
          setStatusMessage(
            `Deleted employee ${target.name} locally (will sync to MongoDB when online).`
          );
        }
      } else {
        void sendWithOfflineQueue(deleteUrl, 'DELETE');
        setStatusMessage(
          `Deleted employee ${target.name} (${target.companyId}) & ${removedBlocksCount} block(s).`
        );
      }
      setDeleteWorkerTarget(null);
    } finally {
      setIsDeletingWorker(false);
    }
  };

  keyActionRef.current = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (deleteWorkerTarget) {
        if (!isDeletingWorker) {
          e.preventDefault();
          setDeleteWorkerTarget(null);
        }
        return;
      }
      if (voucherOpen) {
        e.preventDefault();
        setVoucherOpen(false);
        return;
      }
      if (reportOpen) {
        e.preventDefault();
        setReportOpen(false);
        return;
      }
      if (monthlyOpen) {
        e.preventDefault();
        setMonthlyOpen(false);
        return;
      }
      if (usersOpen) {
        e.preventDefault();
        setUsersOpen(false);
        return;
      }
      if (isEditingWorkerName) {
        e.preventDefault();
        setIsEditingWorkerName(false);
        setEditedWorkerName('');
        return;
      }
      if (isEditingWorkerId) {
        e.preventDefault();
        setIsEditingWorkerId(false);
        setEditedWorkerCompanyId('');
        return;
      }
      if (isNewMode) {
        e.preventDefault();
        setIsNewMode(false);
        setNewWorkerName('');
        setNewWorkerCompanyId('');
        setStagedNewPhoto(undefined);
        return;
      }
      if (selectedBlockId) {
        e.preventDefault();
        handleClearSelectedRowForNewEntry();
        return;
      }
    }

    if (
      deleteWorkerTarget ||
      voucherOpen ||
      reportOpen ||
      monthlyOpen ||
      usersOpen ||
      isEditingWorkerName ||
      isEditingWorkerId
    ) {
      return;
    }

    const codeMap: Record<string, string> = {
      KeyN: 'n',
      KeyS: 's',
      KeyD: 'd',
      KeyM: 'm',
      KeyA: 'a',
      KeyR: 'r',
      KeyC: 'c'
    };
    const rawKey = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    const mappedCode = typeof e.code === 'string' ? codeMap[e.code] : undefined;
    const shortcutKey = mappedCode ?? rawKey;
    if (!shortcutKey) return;

    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (shortcutKey === 's') {
        e.preventDefault();
        e.stopPropagation();
        void handleSaveEntryOrNewEmployee();
      }
      return;
    }

    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    const inputEl = tag === 'INPUT' ? (target as HTMLInputElement) : null;
    const inputType = inputEl?.type?.toLowerCase() ?? '';
    const nonLetterInputTypes = new Set([
      'number',
      'date',
      'time',
      'datetime-local',
      'month',
      'week',
      'checkbox',
      'radio',
      'button',
      'submit',
      'reset',
      'range',
      'color',
      'file'
    ]);
    const isWritableText =
      tag === 'TEXTAREA' ||
      Boolean(target?.isContentEditable) ||
      (inputEl !== null && !inputEl.readOnly && !nonLetterInputTypes.has(inputType));

    if (!e.altKey && isWritableText) return;

    switch (shortcutKey) {
      case 'n':
        e.preventDefault();
        e.stopPropagation();
        handleEnterNewMode();
        break;
      case 's':
        e.preventDefault();
        e.stopPropagation();
        void handleSaveEntryOrNewEmployee();
        break;
      case 'd':
        e.preventDefault();
        e.stopPropagation();
        handleDeleteSelected();
        break;
      case 'm':
        e.preventDefault();
        e.stopPropagation();
        if (isAdmin) {
          setMonthlyOpen(true);
        } else {
          setStatusMessage('Only Admin can open Monthly Deductions.');
        }
        break;
      case 'a':
        e.preventDefault();
        e.stopPropagation();
        if (isNewMode) setIsNewMode(false);
        setViewMode((m) => (m === 'SINGLE' ? 'MULTI' : 'SINGLE'));
        break;
      case 'r':
        e.preventDefault();
        e.stopPropagation();
        setReportOpen(true);
        break;
      case 'c':
        e.preventDefault();
        e.stopPropagation();
        handleCloseReset();
        break;
      default:
        break;
    }
  };

  const activePhotoUrl = isNewMode
    ? stagedNewPhoto
    : resolveWorkerPhoto(photos, activeWorker);

  return (
    <div
      ref={mainWindowRef}
      tabIndex={-1}
      className="min-h-screen lg:h-screen w-full flex flex-col lg:overflow-hidden outline-none"
    >
      {/* Full-Screen Classic Desktop Window */}
      <div className="bevel-out w-full flex-1 flex flex-col min-h-0 app-main-shell">
        {/* Classic Navy-to-Sky Title Bar */}
        <div className="saral-titlebar shrink-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-4 h-4 bg-amber-300 text-[#0a246a] font-extrabold text-[10px] border border-white leading-none">
              AT
            </span>
            <span>Advance Tracker</span>
            {authSession.mode === 'server' && isOnline && !authSession.offline ? (
              mongoSynced ? (
                <span
                  className="bg-[#007a00] text-white text-[10px] font-bold px-1.5 py-0.5 leading-none border border-white/60"
                  title="Connected to live MongoDB database"
                >
                  MongoDB Synced
                </span>
              ) : (
                <span
                  className="bg-amber-600 text-white text-[10px] font-bold px-1.5 py-0.5 leading-none border border-white/60"
                  title="Syncing with MongoDB..."
                >
                  Syncing MongoDB...
                </span>
              )
            ) : (
              <span
                className="bg-[#800000] text-white text-[10px] font-bold px-1.5 py-0.5 leading-none border border-white/60"
                title="Working locally — sign in while online to sync with MongoDB"
              >
                Offline Mode
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="hidden sm:inline text-[11px] text-[#0a246a] bg-white/85 px-1.5 font-semibold">
              {authSession.user.name} ({isAdmin ? 'Admin' : 'Staff User'})
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setUsersOpen(true)}
                className="win-mini-btn text-[#0a246a] font-bold px-2 h-4 text-[10px]"
                title={`Manage up to ${MAX_STAFF_USERS} separate Staff Users under Admin`}
              >
                {staffCount < MAX_STAFF_USERS
                  ? `+ Add User (${staffCount}/${MAX_STAFF_USERS})`
                  : `Users (${staffCount}/${MAX_STAFF_USERS})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setIsEditingWorkerName(false);
                setEditedWorkerName('');
                setIsEditingWorkerId(false);
                setEditedWorkerCompanyId('');
                setVoucherOpen(false);
                setReportOpen(false);
                setMongoSynced(false);
                setAuthSession(null);
              }}
              className="win-mini-btn text-[#800000] font-bold px-2 h-4 text-[10px]"
              title="Sign Out to Login Page"
            >
              Logout
            </button>
            <button
              type="button"
              onClick={handleCloseReset}
              title="Reset Window"
              className="win-mini-btn text-black font-bold leading-none w-5 h-4"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Classic Filter & Search Toolbar with Reset Button */}
        <div className="bg-[#dcd8d0] border-b border-[#808080] px-2 py-1 flex flex-wrap items-center justify-between gap-1.5 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-black">Company:</span>
            <select
              value={companyFilter}
              onChange={(e) => {
                setCompanyFilter(e.target.value);
                setSelectedBlockId(null);
              }}
              className="win-select text-[11px] h-[20px] py-0"
            >
              <option value="ALL">ALL ({workers.length})</option>
              {companies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <span className="font-bold text-black ml-0.5">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setSelectedBlockId(null);
              }}
              className="win-select text-[11px] h-[20px] py-0"
            >
              <option value="ALL">All Balances</option>
              <option value="DUE">Due &gt; 0 (Pending Recovery)</option>
              <option value="CLEARED">Cleared (Due = 0)</option>
            </select>

            <span className="font-bold text-black ml-0.5">Search Name / ID:</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Name, Company ID, or remark..."
              className="win-input text-[11px] h-[20px] w-40 sm:w-48"
            />
            <button
              type="button"
              onClick={handleResetFilters}
              className="win-mini-btn px-2 text-[11px]"
            >
              Reset
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <span className="font-semibold text-[#0a246a] bg-[#ffffe1] border border-[#808080] px-1.5 py-0 tabular-nums leading-[18px]">
              Showing {filteredWorkers.length} Workers ({filteredBlocksCount} Blocks)
            </span>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const fileName = downloadOpeningBalanceTemplate(workers, companyFilter);
                    setStatusMessage(`Downloaded Excel template: ${fileName}`);
                  }}
                  className="win-mini-btn px-2 text-[11px] text-[#004d00]"
                  title={
                    companyFilter === 'ALL'
                      ? 'Download Opening Balance Excel Template (SVJ & JAYAM sheets)'
                      : `Download Opening Balance Excel Template for ${companyFilter}`
                  }
                >
                  {companyFilter === 'ALL' ? 'Template (.xlsx)' : `${companyFilter} Template`}
                </button>
                <button
                  type="button"
                  onClick={() => spreadsheetInputRef.current?.click()}
                  className="win-mini-btn px-2 text-[11px] text-[#0a246a]"
                  title="Load .xlsx or .csv file"
                >
                  Load XLSX/CSV
                </button>
              </>
            )}
            <input
              ref={spreadsheetInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>
        </div>

        {/* Main Window Body */}
        <div className="p-1.5 space-y-1.5 flex-1 flex flex-col min-h-0">
          {/* Top Section: Employee Name + Company ID + Photo + Salary Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-1.5 items-stretch shrink-0">
            {/* Left: Employee Name, Company ID, and Photo Card */}
            <div className="lg:col-span-5 flex flex-col justify-between gap-1">
              <div className="grid grid-cols-12 items-center gap-1">
                <label className="col-span-4 font-bold text-[11px] text-black">
                  Employee Name
                </label>
                <div className="col-span-8 flex items-center gap-1">
                  {isEditingWorkerName && isAdmin && !isNewMode && activeWorker ? (
                    <>
                      <input
                        type="text"
                        autoFocus
                        value={editedWorkerName}
                        onChange={(e) => setEditedWorkerName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveWorkerName();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setIsEditingWorkerName(false);
                            setEditedWorkerName('');
                          }
                        }}
                        placeholder="Employee Name"
                        className="win-input flex-1 min-w-0 font-bold uppercase text-[#0a246a] bg-[#fffff0]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveWorkerName()}
                        className="win-mini-btn px-2 text-[#004d00] shrink-0"
                        title="Save Employee Name"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingWorkerName(false);
                          setEditedWorkerName('');
                        }}
                        className="win-mini-btn px-2 shrink-0"
                        title="Cancel Name Edit"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="flex-1 min-w-0">
                        <EmployeeSelector
                          workers={filteredWorkers}
                          selectedWorkerId={activeWorkerId}
                          statsMap={statsMap}
                          photos={photos}
                          isNewMode={isNewMode}
                          newWorkerName={newWorkerName}
                          onChangeNewWorkerName={setNewWorkerName}
                          onSelect={handleSelectWorker}
                        />
                      </div>
                      {isAdmin && !isNewMode && activeWorker && (
                        <>
                          <button
                            type="button"
                            onClick={handleStartEditWorkerName}
                            title="Edit employee name (Admin only)"
                            className="win-mini-btn px-2 text-[#0a246a] shrink-0"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRequestDeleteWorker(activeWorker)}
                            title="Delete employee & all their entries permanently (Admin only)"
                            className="win-mini-btn px-1.5 text-[#800000] font-bold shrink-0"
                          >
                            Del Emp
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-12 items-center gap-1">
                <label className="col-span-4 font-bold text-[11px] text-black">
                  Company ID / Ref
                </label>
                <div className="col-span-8 flex items-center gap-1">
                  {isNewMode ? (
                    isAddingOrg ? (
                      <>
                        <input
                          type="text"
                          autoFocus
                          value={newOrgInput}
                          onChange={(e) => setNewOrgInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleConfirmNewOrg();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setIsAddingOrg(false);
                              setNewOrgInput('');
                            }
                          }}
                          placeholder="New organization (e.g. APEX)"
                          className="win-input flex-1 min-w-0 font-bold uppercase text-[#0a246a] bg-[#fffff0]"
                        />
                        <button
                          type="button"
                          onClick={handleConfirmNewOrg}
                          className="win-mini-btn px-2 text-[#004d00] shrink-0"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsAddingOrg(false);
                            setNewOrgInput('');
                          }}
                          className="win-mini-btn px-2 shrink-0"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <input
                          type="text"
                          value={newWorkerCompanyId}
                          onChange={(e) => setNewWorkerCompanyId(e.target.value)}
                          placeholder={formatCompanyId(newWorkerCompany, maxRefNo + 1)}
                          title="Employee Company ID"
                          className="win-input w-24 sm:w-28 font-bold text-[#0a246a] bg-[#fffff0]"
                        />
                        <select
                          value={newWorkerCompany}
                          onChange={(e) => {
                            const nextComp = e.target.value;
                            if (nextComp === '__NEW_ORG__') {
                              setIsAddingOrg(true);
                              setNewOrgInput('');
                              return;
                            }
                            setNewWorkerCompany(nextComp);
                            setNewWorkerCompanyId(formatCompanyId(nextComp, maxRefNo + 1));
                          }}
                          className="win-select text-[11px] h-[22px] py-0 font-bold text-[#0a246a]"
                        >
                          {companies.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                          <option value="__NEW_ORG__">+ Add New Organization...</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            setIsAddingOrg(true);
                            setNewOrgInput('');
                          }}
                          title="Create New Organization"
                          className="win-mini-btn px-1.5 text-[#0a246a] font-bold shrink-0"
                        >
                          +
                        </button>
                        <span className="bevel-in-thin bg-[#ffffe1] px-1.5 py-0.5 text-[11px] font-bold text-[#0a246a] flex-1 truncate text-center">
                          Ref #{maxRefNo + 1}
                        </span>
                      </>
                    )
                  ) : isEditingWorkerId && isAdmin && activeWorker ? (
                    <>
                      <input
                        type="text"
                        autoFocus
                        value={editedWorkerCompanyId}
                        onChange={(e) => setEditedWorkerCompanyId(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveWorkerId();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setIsEditingWorkerId(false);
                            setEditedWorkerCompanyId('');
                          }
                        }}
                        placeholder="Company ID"
                        className="win-input w-28 font-bold text-center uppercase text-[#0a246a] bg-[#fffff0] tabular-nums"
                      />
                      <span className="bevel-in-thin bg-white px-2 py-0.5 text-[11px] font-bold text-[#0a246a] flex-1 truncate">
                        {activeWorker.company} • Ref #{activeWorker.refNo}
                      </span>
                      <button
                        type="button"
                        onClick={handleSaveWorkerId}
                        className="win-mini-btn px-2 text-[#004d00] shrink-0"
                        title="Save Employee Company ID"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingWorkerId(false);
                          setEditedWorkerCompanyId('');
                        }}
                        className="win-mini-btn px-2 shrink-0"
                        title="Cancel ID Edit"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <input
                        type="text"
                        readOnly
                        value={activeWorker ? activeWorker.companyId : '-'}
                        title={
                          isAdmin
                            ? 'Employee Company ID (Click Edit to change)'
                            : 'Employee Company ID (Admin only)'
                        }
                        className="win-input w-28 font-bold text-center text-[#0a246a] tabular-nums cursor-default"
                      />
                      <span className="bevel-in-thin bg-white px-2 py-0.5 text-[11px] font-bold text-[#0a246a] flex-1 truncate">
                        {activeWorker
                          ? `${activeWorker.company} • Ref #${activeWorker.refNo}`
                          : 'No worker selected'}
                      </span>
                      {isAdmin && activeWorker && (
                        <button
                          type="button"
                          onClick={handleStartEditWorkerId}
                          title="Edit Employee Company ID (Admin only)"
                          className="win-mini-btn px-2 text-[#0a246a] shrink-0"
                        >
                          Edit
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Employee Photo per Name */}
              <EmployeePhotoCard
                displayName={isNewMode ? newWorkerName.trim() : activeWorker?.name ?? ''}
                companyId={
                  isNewMode
                    ? newWorkerCompanyId.trim().toUpperCase() ||
                      formatCompanyId(newWorkerCompany, maxRefNo + 1)
                    : activeWorker?.companyId
                }
                refLabel={
                  isNewMode
                    ? `Ref #${maxRefNo + 1}`
                    : activeWorker
                      ? `Ref #${activeWorker.refNo}`
                      : '-'
                }
                disabled={!isNewMode && !activeWorker}
                photoUrl={activePhotoUrl}
                onUploadPhoto={handleUploadPhoto}
                onRemovePhoto={handleRemovePhoto}
              />
            </div>

            {/* Right: Clean Salary & Advance Summary */}
            <div className="lg:col-span-7 flex">
              <div className="bevel-out-thin p-1.5 w-full flex flex-col justify-between bg-[#d4d0c8]">
                <div className="flex items-center justify-between gap-2 border-b border-[#808080] pb-0.5 mb-1">
                  <span className="text-[11px] font-bold text-[#0a246a]">
                    Salary &amp; Advance Summary
                  </span>
                  {!isNewMode && activeWorker && (
                    <button
                      type="button"
                      onClick={() => {
                        setVoucherBlockId(selectedBlockId);
                        setVoucherOpen(true);
                      }}
                      title="View, Download PDF, or Print Advance Voucher for selected employee"
                      className="win-mini-btn px-2 h-[19px] text-[10.5px] text-[#0a246a]"
                    >
                      View Voucher ({activeStats.blocks.length})
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 items-end my-auto">
                  <div>
                    <div className="text-[10.5px] font-semibold text-black mb-0.5 whitespace-nowrap">
                      Total Advance
                    </div>
                    <div className="yellow-readout">{formatMoney(displayStats.totalAdvance)}</div>
                  </div>
                  <div>
                    <div className="text-[10.5px] font-semibold text-black mb-0.5 whitespace-nowrap">
                      Total Interest
                    </div>
                    <div className="yellow-readout">{formatMoney(displayStats.totalInterest)}</div>
                  </div>
                  <div>
                    <div className="text-[10.5px] font-semibold text-black mb-0.5 whitespace-nowrap">
                      Total Receipts
                    </div>
                    <div className="yellow-readout">{formatMoney(displayStats.directReceipts)}</div>
                  </div>
                  <div>
                    <div className="text-[10.5px] font-semibold text-black mb-0.5 whitespace-nowrap">
                      Salary Deducted
                    </div>
                    <div className="yellow-readout">{formatMoney(displayStats.deductedSalary)}</div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <div className="text-[10.5px] font-bold text-black mb-0.5 whitespace-nowrap">
                      Total Due
                    </div>
                    <div
                      className={`yellow-readout ${
                        displayStats.totalDue > 0 ? 'text-[#800000]' : 'text-[#004d00]'
                      }`}
                    >
                      {formatMoney(displayStats.totalDue)}
                    </div>
                  </div>
                </div>

                {isAdmin && !isNewMode && activeWorker && (
                  <div className="bevel-in bg-[#ffffe1] px-1.5 py-0.5 mt-1 text-[10.5px] flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span className="font-bold text-[#0a246a]">User Audit (Admin View):</span>
                      <span title={activeWorker.createdByEmail || ''}>
                        <strong>Record Entered By:</strong>{' '}
                        {activeWorker.createdByName ? (
                          <>
                            <span className="font-semibold text-[#0a246a]">
                              {activeWorker.createdByName}
                            </span>{' '}
                            <span className="text-gray-700">
                              ({activeWorker.createdByRole === 'admin' ? 'Admin' : 'User'}
                              {activeWorker.createdAt
                                ? ` • ${new Date(activeWorker.createdAt).toLocaleString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })}`
                                : ''}
                              )
                            </span>
                          </>
                        ) : (
                          <span className="text-gray-500">Not recorded yet</span>
                        )}
                      </span>
                      <span title={activeWorker.updatedByEmail || activeWorker.createdByEmail || ''}>
                        <strong>Last Modified By:</strong>{' '}
                        {activeWorker.updatedByName || activeWorker.createdByName ? (
                          <>
                            <span className="font-semibold text-[#004d00]">
                              {activeWorker.updatedByName || activeWorker.createdByName}
                            </span>{' '}
                            <span className="text-gray-700">
                              (
                              {(activeWorker.updatedByRole || activeWorker.createdByRole) ===
                              'admin'
                                ? 'Admin'
                                : 'User'}
                              {activeWorker.updatedAt
                                ? ` • ${new Date(activeWorker.updatedAt).toLocaleString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })}`
                                : ''}
                              )
                            </span>
                          </>
                        ) : (
                          <span className="text-gray-500">Not recorded yet</span>
                        )}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Middle Entry Form Panel */}
          <div className="shrink-0">
            <LedgerEntryForm
              form={form}
              viewMode={viewMode}
              userRole={authSession.user.role}
              isEditingRow={Boolean(selectedBlockId)}
              advanceTypes={advanceTypes}
              onAddAdvanceType={(newType) => {
                setCustomAdvanceTypes((prev) => {
                  const exists = prev.some((t) => t.toLowerCase() === newType.toLowerCase());
                  return exists ? prev : [...prev, newType];
                });
                setStatusMessage(`Added advance name "${newType}".`);
              }}
              onChangeForm={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
              onChangeViewMode={setViewMode}
              onAddEntry={handleSaveEntryOrNewEmployee}
              onResetForm={handleEnterNewMode}
              onClearSelectedRow={handleClearSelectedRowForNewEntry}
              onApplyMonthlyDeduction={handleApplyMonthlyDeduction}
            />
          </div>

          {/* Folder Tabs & Sunken Data Grid */}
          <LedgerTable
            rows={tableRows}
            activeTab={activeTab}
            viewMode={viewMode}
            isAdmin={isAdmin}
            selectedBlockId={selectedBlockId}
            activeWorkerLabel={
              viewMode === 'MULTI'
                ? `Multi-Allot View — ${filteredBlocksCount} blocks across ${filteredWorkers.length} workers`
                : isNewMode
                  ? 'New Employee — Enter Company ID, Name & Amount, or click ▼ to pick existing employee'
                  : activeWorker
                    ? `Employee: ${activeWorker.name} (ID: ${activeWorker.companyId} | ${activeWorker.company})`
                    : 'Individual Worker Ledger'
            }
            onChangeTab={setActiveTab}
            onSelectRow={handleSelectRow}
            emptyMessage={
              isNewMode
                ? 'New employee sheet — enter Company ID, Name & Total Advance Amount above and click Save (or click ▼ to select an existing employee).'
                : undefined
            }
          />

          {/* Color Legend Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-0.5 bg-[#d4d0c8] text-[10.5px] shrink-0">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1">
                <span
                  className="inline-block w-4 h-2.5 border border-[#404040]"
                  style={{ backgroundColor: 'var(--cell-green)' }}
                />
                <span>Amount Paid</span>
              </div>
              <div className="flex items-center gap-1">
                <span
                  className="inline-block w-4 h-2.5 border border-[#404040]"
                  style={{ backgroundColor: 'var(--cell-lavender)' }}
                />
                <span>Total Recovery equal to Amount Paid</span>
              </div>
              <div className="flex items-center gap-1">
                <span
                  className="inline-block w-4 h-2.5 border border-[#404040]"
                  style={{ backgroundColor: 'var(--cell-red)' }}
                />
                <span>Total Recovery not equal to Amount Paid</span>
              </div>
            </div>

            <div className="text-[10.5px] font-bold text-[#0a246a]">{statusMessage}</div>
          </div>

          {/* Bottom 7 Glossy Cyan Action Buttons (Keyboard Friendly: N/S/D/M/A/R/C or Alt+Key) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-1.5 pt-0.5 shrink-0">
            <button
              type="button"
              onClick={handleEnterNewMode}
              title="New Employee (Press N or Alt+N)"
              className={`glossy-cyan-btn ${isNewMode ? 'active-mode' : ''}`}
            >
              <u>N</u>ew
            </button>
            <button
              type="button"
              onClick={() => void handleSaveEntryOrNewEmployee()}
              title="Save Entry (Press S or Alt+S / Ctrl+S)"
              className="glossy-cyan-btn"
            >
              <u>S</u>ave
            </button>
            <button
              type="button"
              disabled={!isAdmin}
              onClick={handleDeleteSelected}
              title={isAdmin ? 'Delete selected row (Press D or Alt+D)' : 'Admin only'}
              className={`glossy-cyan-btn ${!isAdmin ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <u>D</u>elete
            </button>
            <button
              type="button"
              disabled={!isAdmin}
              onClick={() => setMonthlyOpen(true)}
              title={isAdmin ? 'Monthly deduction overview & exports (Press M or Alt+M)' : 'Admin only'}
              className={`glossy-cyan-btn ${!isAdmin ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <u>M</u>onthly
            </button>
            <button
              type="button"
              onClick={() => {
                if (isNewMode) setIsNewMode(false);
                setViewMode((m) => (m === 'SINGLE' ? 'MULTI' : 'SINGLE'));
              }}
              title="Toggle Multi Allot (Press A or Alt+A)"
              className={`glossy-cyan-btn ${viewMode === 'MULTI' ? 'active-mode' : ''}`}
            >
              Multi <u>A</u>llot
            </button>
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              title="Generate Excel / PDF Report (Press R or Alt+R)"
              className="glossy-cyan-btn"
            >
              Generate <u>R</u>eport
            </button>
            <button
              type="button"
              onClick={handleCloseReset}
              title="Close / Reset View (Press C or Alt+C)"
              className="glossy-cyan-btn"
            >
              <u>C</u>lose
            </button>
          </div>
        </div>
      </div>

      <ReportModal
        isOpen={reportOpen}
        workers={workers}
        blocks={blocks}
        companies={companies}
        initialCompany={companyFilter}
        activeWorkerId={activeWorkerId}
        onClose={() => setReportOpen(false)}
        onSelectWorker={handleSelectWorker}
        onGenerated={(files: string[], fmt: ReportFormat) => {
          setStatusMessage(
            `Generated ${fmt === 'BOTH' ? 'Excel & PDF' : fmt} report: ${files.join(', ')}`
          );
        }}
        onVouchersGenerated={(fileName: string, count: number) => {
          setStatusMessage(
            `Downloaded ${count} Advance Voucher${count === 1 ? '' : 's'} PDF (2 per page): ${fileName}`
          );
        }}
      />

      <MonthlyModal
        isOpen={monthlyOpen}
        workers={workers}
        blocks={blocks}
        companyFilter={companyFilter}
        onClose={() => setMonthlyOpen(false)}
        onExported={(files) => setStatusMessage(`Exported: ${files.join(', ')}`)}
      />

      <UsersModal
        isOpen={usersOpen}
        session={authSession}
        onClose={() => setUsersOpen(false)}
        onUsersUpdated={(cnt) => setStaffCount(cnt)}
      />

      <PaymentVoucherDrawer
        isOpen={voucherOpen}
        worker={activeWorker}
        workerBlocks={activeStats.blocks}
        selectedBlockId={voucherBlockId}
        onSelectBlockId={(id) => setVoucherBlockId(id)}
        onClose={() => setVoucherOpen(false)}
      />

      {deleteWorkerTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3">
          <div className="bevel-out w-full max-w-md shadow-2xl">
            <div className="saral-titlebar">
              <span>Confirm Delete Employee</span>
              <button
                type="button"
                disabled={isDeletingWorker}
                onClick={() => setDeleteWorkerTarget(null)}
                className="win-mini-btn text-black font-bold w-5 h-4"
              >
                ✕
              </button>
            </div>
            <div className="p-3 bg-[#d4d0c8] space-y-2.5 text-[11px] text-black">
              <div className="bevel-in bg-[#fff4f4] border border-[#800000] p-2.5 space-y-1">
                <div className="font-bold text-[#800000] text-[12px]">
                  Permanently delete this employee from Ledger &amp; Database?
                </div>
                <div>
                  <strong>Employee:</strong> {deleteWorkerTarget.name}
                </div>
                <div>
                  <strong>Company ID:</strong> {deleteWorkerTarget.companyId} ({deleteWorkerTarget.company} • Ref #{deleteWorkerTarget.refNo})
                </div>
                <div>
                  <strong>Linked Entries:</strong>{' '}
                  {(statsMap.get(deleteWorkerTarget.id)?.blocks.length ?? 0)} block(s) •{' '}
                  <strong>Balance Due:</strong> ₹
                  {formatMoney(statsMap.get(deleteWorkerTarget.id)?.totalDue ?? 0)}
                </div>
              </div>

              {workers.filter(
                (w) =>
                  w.name.trim().toUpperCase() ===
                  deleteWorkerTarget.name.trim().toUpperCase()
              ).length > 1 && (
                <div className="bevel-in bg-[#eef9ee] border border-[#006600] px-2 py-1.5 text-[10.5px] text-[#004d00] font-semibold">
                  Duplicate name detected — deleting this entry will safely keep the other
                  employee record and shared photo intact.
                </div>
              )}

              <p className="text-[11px] text-[#404040]">
                This action removes the employee profile and all advance entries associated with{' '}
                <strong>{deleteWorkerTarget.companyId}</strong> from this workspace and MongoDB.
                This cannot be undone.
              </p>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isDeletingWorker}
                  onClick={() => void handleConfirmDeleteWorker()}
                  className="win-mini-btn px-3 h-6 text-[#800000] font-bold"
                >
                  {isDeletingWorker ? 'Deleting...' : 'Delete Employee'}
                </button>
                <button
                  type="button"
                  disabled={isDeletingWorker}
                  onClick={() => setDeleteWorkerTarget(null)}
                  className="win-mini-btn px-3 h-6 font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
