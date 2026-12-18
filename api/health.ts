import type { ApiRequest, ApiResponse } from '../lib/httpTypes.js';
import { getDatabase, isMongoConfigured } from '../lib/mongodb.js';

export default async function handler(_req: ApiRequest, res: ApiResponse) {
  if (!isMongoConfigured()) {
    return res.status(200).json({ configured: false, connected: false });
  }

  try {
    const db = await getDatabase();
    await db.command({ ping: 1 });
    return res.status(200).json({ configured: true, connected: true });
  } catch (err) {
    return res.status(500).json({
      configured: true,
      connected: false,
      error: err instanceof Error ? err.message : 'Connection failed'
    });
  }
}
