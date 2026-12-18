import { Db, MongoClient } from 'mongodb';

const globalWithMongo = globalThis as typeof globalThis & {
  __mongoClientPromise?: Promise<MongoClient>;
};

export function isMongoConfigured(): boolean {
  return Boolean(process.env.MONGODB_URI && process.env.MONGODB_URI.trim().length > 0);
}

export async function getDatabase(): Promise<Db> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error('MONGODB_URI is not configured');
  }

  if (!globalWithMongo.__mongoClientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000
    });
    globalWithMongo.__mongoClientPromise = client.connect();
  }

  const client = await globalWithMongo.__mongoClientPromise;
  const dbName = process.env.MONGODB_DB?.trim() || 'advance_tracker';
  return client.db(dbName);
}
