import type { ApiRequest, ApiResponse } from '../lib/httpTypes.js';
import { requireAuth } from '../lib/auth.js';
import { getDatabase, isMongoConfigured } from '../lib/mongodb.js';

interface EmployeePhotoDoc {
  workerKey: string;
  workerName: string;
  companyId?: string;
  dataUrl: string;
  updatedAt: string;
}

function asCleanString(val: unknown, maxLen = 120): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');

  if (!isMongoConfigured()) {
    return res.status(503).json({ error: 'MONGODB_URI not configured', fallback: true });
  }

  const authUser = await requireAuth(req, res);
  if (!authUser) return;

  try {
    const db = await getDatabase();
    const photosCol = db.collection<EmployeePhotoDoc>('employee_photos');

    if (req.method === 'GET') {
      const docs = await photosCol.find({}, { projection: { _id: 0 } }).toArray();
      const map: Record<string, string> = {};
      for (const doc of docs) {
        if (doc.workerKey && doc.dataUrl) {
          map[doc.workerKey] = doc.dataUrl;
          if (doc.workerName) {
            const upperNameKey = `name:${doc.workerName.trim().toUpperCase()}`;
            if (!map[upperNameKey]) {
              map[upperNameKey] = doc.dataUrl;
            }
          }
          if (doc.companyId) {
            const upperCidKey = `cid:${doc.companyId.trim().toUpperCase()}`;
            if (!map[upperCidKey]) {
              map[upperCidKey] = doc.dataUrl;
            }
          }
        }
      }
      return res.status(200).json({ photos: map });
    }

    if (req.method === 'PUT') {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const workerId = asCleanString(body.workerId, 64);
      const workerName = asCleanString(body.workerName, 120).toUpperCase();
      const companyId = asCleanString(body.companyId, 60).toUpperCase();
      const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';

      if (
        !workerId ||
        !/^data:image\/[a-z0-9.+-]+;base64,/i.test(dataUrl) ||
        dataUrl.length > 900_000
      ) {
        return res
          .status(400)
          .json({ error: 'Invalid photo payload or image size exceeds 900KB limit.' });
      }

      const now = new Date().toISOString();
      const ops: Promise<unknown>[] = [
        photosCol.updateOne(
          { workerKey: { $eq: workerId } },
          {
            $set: {
              workerKey: workerId,
              workerName,
              ...(companyId ? { companyId } : {}),
              dataUrl,
              updatedAt: now
            }
          },
          { upsert: true }
        )
      ];
      if (workerName) {
        const nameKey = `name:${workerName}`;
        ops.push(
          photosCol.updateOne(
            { workerKey: { $eq: nameKey } },
            {
              $set: {
                workerKey: nameKey,
                workerName,
                ...(companyId ? { companyId } : {}),
                dataUrl,
                updatedAt: now
              }
            },
            { upsert: true }
          )
        );
      }
      if (companyId) {
        const cidKey = `cid:${companyId}`;
        ops.push(
          photosCol.updateOne(
            { workerKey: { $eq: cidKey } },
            {
              $set: {
                workerKey: cidKey,
                workerName,
                companyId,
                dataUrl,
                updatedAt: now
              }
            },
            { upsert: true }
          )
        );
      }
      await Promise.all(ops);
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const workerId = asCleanString(req.query.workerId ?? body.workerId, 64);
      const workerName = asCleanString(req.query.workerName ?? body.workerName, 120);
      const companyId = asCleanString(req.query.companyId ?? body.companyId, 60).toUpperCase();
      if (!workerId) {
        return res.status(400).json({ error: 'workerId is required' });
      }
      const ops: Promise<unknown>[] = [photosCol.deleteOne({ workerKey: { $eq: workerId } })];
      if (workerName) {
        const upperName = workerName.trim().toUpperCase();
        ops.push(photosCol.deleteOne({ workerKey: { $eq: `name:${workerName}` } }));
        if (upperName && upperName !== workerName) {
          ops.push(photosCol.deleteOne({ workerKey: { $eq: `name:${upperName}` } }));
        }
      }
      if (companyId) {
        ops.push(photosCol.deleteOne({ workerKey: { $eq: `cid:${companyId}` } }));
      }
      await Promise.all(ops);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Photo operation failed'
    });
  }
}
