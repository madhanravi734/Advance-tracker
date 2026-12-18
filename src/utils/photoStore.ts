const DB_NAME = 'advance_tracker_photos_v1';
const STORE_NAME = 'employee_photos';

function openPhotoDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadAllEmployeePhotos(): Promise<Record<string, string>> {
  try {
    const db = await openPhotoDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const result: Record<string, string> = {};
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          result[String(cursor.key)] = String(cursor.value);
          cursor.continue();
        } else {
          resolve(result);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  } catch {
    return {};
  }
}

export async function saveEmployeePhoto(workerKey: string, dataUrl: string): Promise<void> {
  const db = await openPhotoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(dataUrl, workerKey);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function deleteEmployeePhoto(workerKey: string): Promise<void> {
  const db = await openPhotoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(workerKey);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export function resolveWorkerPhoto(
  photos: Record<string, string>,
  worker?: { id?: string; companyId?: string; name?: string } | null
): string | undefined {
  if (!worker) return undefined;
  if (worker.id && photos[worker.id]) return photos[worker.id];
  if (worker.companyId) {
    const cidKey = `cid:${worker.companyId.trim().toUpperCase()}`;
    if (photos[cidKey]) return photos[cidKey];
  }
  if (worker.name) {
    const cleanName = worker.name.trim().toUpperCase();
    if (photos[`name:${cleanName}`]) return photos[`name:${cleanName}`];
    if (photos[`name:${worker.name}`]) return photos[`name:${worker.name}`];
  }
  return undefined;
}

/**
 * Compresses an uploaded image file to a crisp thumbnail (max 256px)
 * and guarantees the encoded data URL fits cleanly within API & MongoDB limits.
 */
export function compressImageFile(file: File, maxSize = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid or unsupported image file.'));
      img.onload = () => {
        const renderAt = (targetSize: number, quality: number): string | null => {
          const canvas = document.createElement('canvas');
          const scale = Math.min(targetSize / img.width, targetSize / img.height, 1);
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL('image/jpeg', quality);
        };

        const attempts: Array<[number, number]> = [
          [maxSize, 0.85],
          [maxSize, 0.7],
          [192, 0.65],
          [160, 0.55]
        ];
        for (const [size, quality] of attempts) {
          const output = renderAt(size, quality);
          if (output && output.length <= 350_000) {
            resolve(output);
            return;
          }
        }
        const fallback = renderAt(140, 0.5);
        if (fallback && fallback.length <= 850_000) {
          resolve(fallback);
          return;
        }
        reject(new Error('Could not compress image to fit upload limit.'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
