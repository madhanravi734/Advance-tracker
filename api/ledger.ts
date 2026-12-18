import type { ApiRequest, ApiResponse } from '../lib/httpTypes.js';
import { requireAuth } from '../lib/auth.js';
import { getDatabase, isMongoConfigured } from '../lib/mongodb.js';

interface WorkerInput {
  id: string;
  companyId: string;
  refNo: number;
  name: string;
  company: string;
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

interface BlockInput {
  blockId: string;
  workerId: string;
  companyId: string;
  workerName: string;
  refNo: number;
  company: string;
  sheetName: string;
  slNo: number;
  advanceName: string;
  date: string;
  isoDate: string;
  monthKey: string;
  monthLabel: string;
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

function asCleanRole(val: unknown): 'admin' | 'staff' | undefined {
  return val === 'admin' || val === 'staff' ? val : undefined;
}

function asCleanString(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function asFiniteNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeCompany(val: unknown): string {
  const upper = asCleanString(val, 40).toUpperCase();
  if (upper === 'JEI' || upper === 'JAYAM') return 'JAYAM';
  return upper || 'SVJ';
}

function normalizeCompanyId(company: string, refNo: number, rawId: unknown): string {
  const clean = asCleanString(rawId, 60).toUpperCase();
  if (clean) {
    return clean.replace(/^JEI(?=[-_0-9])/, 'JAYAM');
  }
  return `${company}-${String(Math.max(1, refNo)).padStart(3, '0')}`;
}

function sanitizeWorker(raw: Record<string, unknown>): WorkerInput | null {
  const id = asCleanString(raw.id, 64);
  const name = asCleanString(raw.name, 120);
  if (!id || !name) return null;
  const refNo = Math.max(0, Math.round(asFiniteNumber(raw.refNo, 0)));
  const company = normalizeCompany(raw.company);
  const companyId = normalizeCompanyId(company, refNo, raw.companyId);
  const sheetName = (asCleanString(raw.sheetName, 80) || `Sheet-01 (${company})`).replace(
    /\(JEI\)/gi,
    '(JAYAM)'
  );
  return {
    id,
    companyId,
    refNo,
    name,
    company,
    sheetName,
    ...(asCleanString(raw.createdByName, 80) ? { createdByName: asCleanString(raw.createdByName, 80) } : {}),
    ...(asCleanString(raw.createdByEmail, 120) ? { createdByEmail: asCleanString(raw.createdByEmail, 120) } : {}),
    ...(asCleanRole(raw.createdByRole) ? { createdByRole: asCleanRole(raw.createdByRole) } : {}),
    ...(asCleanString(raw.createdAt, 40) ? { createdAt: asCleanString(raw.createdAt, 40) } : {}),
    ...(asCleanString(raw.updatedByName, 80) ? { updatedByName: asCleanString(raw.updatedByName, 80) } : {}),
    ...(asCleanString(raw.updatedByEmail, 120) ? { updatedByEmail: asCleanString(raw.updatedByEmail, 120) } : {}),
    ...(asCleanRole(raw.updatedByRole) ? { updatedByRole: asCleanRole(raw.updatedByRole) } : {}),
    ...(asCleanString(raw.updatedAt, 40) ? { updatedAt: asCleanString(raw.updatedAt, 40) } : {})
  };
}

function sanitizeBlock(raw: Record<string, unknown>): BlockInput | null {
  const blockId = asCleanString(raw.blockId, 80);
  const workerId = asCleanString(raw.workerId, 64);
  const workerName = asCleanString(raw.workerName, 120);
  if (!blockId || !workerId || !workerName) return null;

  const refNo = Math.max(0, Math.round(asFiniteNumber(raw.refNo, 0)));
  const company = normalizeCompany(raw.company);
  const companyId = normalizeCompanyId(company, refNo, raw.companyId);
  const sheetName = (asCleanString(raw.sheetName, 80) || `Sheet-01 (${company})`).replace(
    /\(JEI\)/gi,
    '(JAYAM)'
  );

  return {
    blockId,
    workerId,
    companyId,
    workerName,
    refNo,
    company,
    sheetName,
    slNo: Math.max(1, Math.round(asFiniteNumber(raw.slNo, 1))),
    advanceName: asCleanString(raw.advanceName, 80) || 'Salary Advance',
    date: asCleanString(raw.date, 20),
    isoDate: asCleanString(raw.isoDate, 20),
    monthKey: asCleanString(raw.monthKey, 12),
    monthLabel: asCleanString(raw.monthLabel, 20),
    amount: Math.max(0, asFiniteNumber(raw.amount, 0)),
    interest: Math.max(0, asFiniteNumber(raw.interest, 0)),
    emi: Math.max(0, asFiniteNumber(raw.emi, 0)),
    installments: Math.max(1, Math.round(asFiniteNumber(raw.installments, 1))),
    recovered: Math.max(0, asFiniteNumber(raw.recovered, 0)),
    deductedFromSalary: Math.max(0, asFiniteNumber(raw.deductedFromSalary, 0)),
    directReceipts: Math.max(0, asFiniteNumber(raw.directReceipts, 0)),
    noRecovery: Boolean(raw.noRecovery),
    remarks: asCleanString(raw.remarks, 250),
    ...(asCleanString(raw.enteredByName, 80) ? { enteredByName: asCleanString(raw.enteredByName, 80) } : {}),
    ...(asCleanString(raw.enteredByEmail, 120) ? { enteredByEmail: asCleanString(raw.enteredByEmail, 120) } : {}),
    ...(asCleanRole(raw.enteredByRole) ? { enteredByRole: asCleanRole(raw.enteredByRole) } : {}),
    ...(asCleanString(raw.enteredAt, 40) ? { enteredAt: asCleanString(raw.enteredAt, 40) } : {}),
    ...(asCleanString(raw.updatedByName, 80) ? { updatedByName: asCleanString(raw.updatedByName, 80) } : {}),
    ...(asCleanString(raw.updatedByEmail, 120) ? { updatedByEmail: asCleanString(raw.updatedByEmail, 120) } : {}),
    ...(asCleanRole(raw.updatedByRole) ? { updatedByRole: asCleanRole(raw.updatedByRole) } : {}),
    ...(asCleanString(raw.updatedAt, 40) ? { updatedAt: asCleanString(raw.updatedAt, 40) } : {})
  };
}

function stripDeductionFieldsForStaff(block: BlockInput): BlockInput {
  return {
    ...block,
    interest: 0,
    emi: 0,
    installments: 1,
    recovered: 0,
    deductedFromSalary: 0,
    directReceipts: 0,
    noRecovery: false
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');

  if (!isMongoConfigured()) {
    return res.status(503).json({ error: 'MONGODB_URI not configured', fallback: true });
  }

  const authUser = await requireAuth(req, res);
  if (!authUser) return;
  const isAdmin = authUser.role === 'admin';

  try {
    const db = await getDatabase();
    const workersCol = db.collection<WorkerInput>('workers');
    const blocksCol = db.collection<BlockInput>('ledger_blocks');

    if (req.method === 'GET') {
      const [rawWorkers, rawBlocks] = await Promise.all([
        workersCol.find({}, { projection: { _id: 0 } }).sort({ refNo: 1 }).toArray(),
        blocksCol.find({}, { projection: { _id: 0 } }).toArray()
      ]);

      const workers = rawWorkers
        .map((w) => sanitizeWorker(w as unknown as Record<string, unknown>))
        .filter((w): w is WorkerInput => w !== null);
      const workerCompanyIdMap = new Map(workers.map((w) => [w.id, w.companyId]));
      const blocks = rawBlocks
        .map((b) => sanitizeBlock(b as unknown as Record<string, unknown>))
        .filter((b): b is BlockInput => b !== null)
        .map((b) => ({
          ...b,
          companyId: workerCompanyIdMap.get(b.workerId) ?? b.companyId
        }));

      return res.status(200).json({ workers, blocks });
    }

    if (req.method === 'POST') {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const action = asCleanString(body.action, 40);

      if (action === 'replace_all') {
        if (!isAdmin) {
          return res.status(403).json({ error: 'Only Admin can replace or import the full ledger.' });
        }
        const rawWorkers = Array.isArray(body.workers) ? body.workers : [];
        const rawBlocks = Array.isArray(body.blocks) ? body.blocks : [];
        const cleanWorkers = rawWorkers
          .map((w) => (w && typeof w === 'object' ? sanitizeWorker(w as Record<string, unknown>) : null))
          .filter((w): w is WorkerInput => w !== null);
        const cleanBlocks = rawBlocks
          .map((b) => (b && typeof b === 'object' ? sanitizeBlock(b as Record<string, unknown>) : null))
          .filter((b): b is BlockInput => b !== null);

        await workersCol.deleteMany({});
        await blocksCol.deleteMany({});
        if (cleanWorkers.length > 0) await workersCol.insertMany(cleanWorkers);
        if (cleanBlocks.length > 0) await blocksCol.insertMany(cleanBlocks);

        return res.status(200).json({
          ok: true,
          workers: cleanWorkers.length,
          blocks: cleanBlocks.length
        });
      }

      if (action === 'create_worker') {
        const rawWorker = body.worker;
        if (!rawWorker || typeof rawWorker !== 'object') {
          return res.status(400).json({ error: 'Invalid worker payload' });
        }
        const parsedWorker = sanitizeWorker(rawWorker as Record<string, unknown>);
        if (!parsedWorker) {
          return res.status(400).json({ error: 'Missing required worker fields' });
        }
        const nowIso = new Date().toISOString();
        const cleanWorker: WorkerInput = {
          ...parsedWorker,
          createdByName: authUser.name,
          createdByEmail: authUser.email,
          createdByRole: authUser.role,
          createdAt: nowIso,
          updatedByName: authUser.name,
          updatedByEmail: authUser.email,
          updatedByRole: authUser.role,
          updatedAt: nowIso
        };
        await workersCol.updateOne(
          { id: { $eq: cleanWorker.id } },
          { $set: cleanWorker },
          { upsert: true }
        );

        let cleanBlock: BlockInput | null = null;
        if (body.block && typeof body.block === 'object') {
          const parsedBlock = sanitizeBlock(body.block as Record<string, unknown>);
          if (parsedBlock) {
            cleanBlock = {
              ...(isAdmin ? parsedBlock : stripDeductionFieldsForStaff(parsedBlock)),
              enteredByName: authUser.name,
              enteredByEmail: authUser.email,
              enteredByRole: authUser.role,
              enteredAt: nowIso,
              updatedByName: authUser.name,
              updatedByEmail: authUser.email,
              updatedByRole: authUser.role,
              updatedAt: nowIso
            };
            await blocksCol.updateOne(
              { blockId: { $eq: cleanBlock.blockId } },
              { $set: cleanBlock },
              { upsert: true }
            );
          }
        }
        return res.status(201).json({ ok: true, worker: cleanWorker, block: cleanBlock });
      }

      if (action === 'update_worker_name') {
        if (!isAdmin) {
          return res.status(403).json({ error: 'Only Admin can edit employee names.' });
        }
        const workerId = asCleanString(body.workerId, 64);
        const cleanName = asCleanString(body.name, 120).toUpperCase();
        if (!workerId || !cleanName) {
          return res.status(400).json({ error: 'workerId and non-empty name are required' });
        }
        const nowIso = new Date().toISOString();
        await Promise.all([
          workersCol.updateOne(
            { id: { $eq: workerId } },
            {
              $set: {
                name: cleanName,
                updatedByName: authUser.name,
                updatedByEmail: authUser.email,
                updatedByRole: authUser.role,
                updatedAt: nowIso
              }
            }
          ),
          blocksCol.updateMany(
            { workerId: { $eq: workerId } },
            {
              $set: {
                workerName: cleanName,
                updatedByName: authUser.name,
                updatedByEmail: authUser.email,
                updatedByRole: authUser.role,
                updatedAt: nowIso
              }
            }
          )
        ]);
        return res.status(200).json({ ok: true, workerId, name: cleanName });
      }

      if (action === 'update_worker_company_id') {
        if (!isAdmin) {
          return res.status(403).json({ error: 'Only Admin can edit employee Company IDs.' });
        }
        const workerId = asCleanString(body.workerId, 64);
        const cleanCompanyId = asCleanString(body.companyId, 40).toUpperCase();
        if (!workerId || !cleanCompanyId) {
          return res.status(400).json({ error: 'workerId and non-empty companyId are required' });
        }
        const duplicate = await workersCol.findOne({
          id: { $ne: workerId },
          companyId: { $eq: cleanCompanyId }
        });
        if (duplicate) {
          return res.status(409).json({
            error: `Company ID ${cleanCompanyId} is already assigned to ${duplicate.name}.`
          });
        }
        const nowIso = new Date().toISOString();
        await Promise.all([
          workersCol.updateOne(
            { id: { $eq: workerId } },
            {
              $set: {
                companyId: cleanCompanyId,
                updatedByName: authUser.name,
                updatedByEmail: authUser.email,
                updatedByRole: authUser.role,
                updatedAt: nowIso
              }
            }
          ),
          blocksCol.updateMany(
            { workerId: { $eq: workerId } },
            {
              $set: {
                companyId: cleanCompanyId,
                updatedByName: authUser.name,
                updatedByEmail: authUser.email,
                updatedByRole: authUser.role,
                updatedAt: nowIso
              }
            }
          )
        ]);
        return res.status(200).json({ ok: true, workerId, companyId: cleanCompanyId });
      }

      const rawBlock = body.block;
      if (!rawBlock || typeof rawBlock !== 'object') {
        return res.status(400).json({ error: 'Invalid block payload' });
      }
      const parsedBlock = sanitizeBlock(rawBlock as Record<string, unknown>);
      if (!parsedBlock) {
        return res.status(400).json({ error: 'Missing required block fields' });
      }
      const nowIso = new Date().toISOString();
      const cleanBlock: BlockInput = {
        ...(isAdmin ? parsedBlock : stripDeductionFieldsForStaff(parsedBlock)),
        enteredByName: authUser.name,
        enteredByEmail: authUser.email,
        enteredByRole: authUser.role,
        enteredAt: nowIso,
        updatedByName: authUser.name,
        updatedByEmail: authUser.email,
        updatedByRole: authUser.role,
        updatedAt: nowIso
      };

      await Promise.all([
        blocksCol.updateOne(
          { blockId: { $eq: cleanBlock.blockId } },
          { $set: cleanBlock },
          { upsert: true }
        ),
        workersCol.updateOne(
          { id: { $eq: cleanBlock.workerId } },
          {
            $set: {
              updatedByName: authUser.name,
              updatedByEmail: authUser.email,
              updatedByRole: authUser.role,
              updatedAt: nowIso
            }
          }
        )
      ]);
      return res.status(201).json({ ok: true, block: cleanBlock });
    }

    if (req.method === 'PATCH') {
      if (!isAdmin) {
        return res.status(403).json({
          error: 'Only Admin can set monthly salary deductions or edit existing entries.'
        });
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawBlock = body.block;
      if (!rawBlock || typeof rawBlock !== 'object') {
        return res.status(400).json({ error: 'Invalid block payload' });
      }
      const parsedBlock = sanitizeBlock(rawBlock as Record<string, unknown>);
      if (!parsedBlock) {
        return res.status(400).json({ error: 'Missing required block fields' });
      }

      const existingBlock = await blocksCol.findOne(
        { blockId: { $eq: parsedBlock.blockId } },
        { projection: { enteredByName: 1, enteredByEmail: 1, enteredByRole: 1, enteredAt: 1 } }
      );
      const nowIso = new Date().toISOString();
      const cleanBlock: BlockInput = {
        ...parsedBlock,
        enteredByName: existingBlock?.enteredByName || parsedBlock.enteredByName || authUser.name,
        enteredByEmail: existingBlock?.enteredByEmail || parsedBlock.enteredByEmail || authUser.email,
        enteredByRole: existingBlock?.enteredByRole || parsedBlock.enteredByRole || authUser.role,
        enteredAt: existingBlock?.enteredAt || parsedBlock.enteredAt || nowIso,
        updatedByName: authUser.name,
        updatedByEmail: authUser.email,
        updatedByRole: authUser.role,
        updatedAt: nowIso
      };

      await Promise.all([
        blocksCol.updateOne(
          { blockId: { $eq: cleanBlock.blockId } },
          { $set: cleanBlock }
        ),
        workersCol.updateOne(
          { id: { $eq: cleanBlock.workerId } },
          {
            $set: {
              updatedByName: authUser.name,
              updatedByEmail: authUser.email,
              updatedByRole: authUser.role,
              updatedAt: nowIso
            }
          }
        )
      ]);
      return res.status(200).json({ ok: true, block: cleanBlock });
    }

    if (req.method === 'DELETE') {
      if (!isAdmin) {
        return res.status(403).json({
          error: 'Only Admin can delete ledger entries or employees.'
        });
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const workerId = asCleanString(req.query.workerId ?? body.workerId, 64);
      if (workerId) {
        const existingWorker = await workersCol.findOne({ id: { $eq: workerId } });
        const photosCol = db.collection<{ workerKey: string }>('employee_photos');
        const [, deletedBlocksRes] = await Promise.all([
          workersCol.deleteOne({ id: { $eq: workerId } }),
          blocksCol.deleteMany({ workerId: { $eq: workerId } }),
          photosCol.deleteOne({ workerKey: { $eq: workerId } })
        ]);

        if (existingWorker) {
          const cleanName = existingWorker.name.trim().toUpperCase();
          const cleanCid = existingWorker.companyId.trim().toUpperCase();
          const [otherWithName, otherWithCid] = await Promise.all([
            cleanName ? workersCol.findOne({ name: { $eq: cleanName } }) : Promise.resolve(null),
            cleanCid ? workersCol.findOne({ companyId: { $eq: cleanCid } }) : Promise.resolve(null)
          ]);
          const photoDeletes: Promise<unknown>[] = [];
          if (!otherWithName && cleanName) {
            photoDeletes.push(photosCol.deleteOne({ workerKey: { $eq: `name:${cleanName}` } }));
            if (existingWorker.name !== cleanName) {
              photoDeletes.push(
                photosCol.deleteOne({ workerKey: { $eq: `name:${existingWorker.name}` } })
              );
            }
          }
          if (!otherWithCid && cleanCid) {
            photoDeletes.push(photosCol.deleteOne({ workerKey: { $eq: `cid:${cleanCid}` } }));
          }
          if (photoDeletes.length > 0) {
            await Promise.all(photoDeletes);
          }
        }

        return res.status(200).json({
          ok: true,
          workerId,
          deletedBlocks: deletedBlocksRes.deletedCount
        });
      }

      const blockId = asCleanString(req.query.blockId ?? body.blockId, 80);
      if (!blockId) {
        return res.status(400).json({ error: 'blockId or workerId is required' });
      }
      await blocksCol.deleteOne({ blockId: { $eq: blockId } });
      return res.status(200).json({ ok: true, blockId });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Database operation failed'
    });
  }
}
