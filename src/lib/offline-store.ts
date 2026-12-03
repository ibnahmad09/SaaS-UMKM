"use client";

export interface OfflineQueueItem {
  clientUuid: string;
  tenantId: string;
  type: "create_order" | "update_status" | "record_payment";
  payload: Record<string, unknown>;
  createdAt: string;
}

const DB_NAME = "mall_digital_umkm_offline_v1";
const DB_VERSION = 1;
const QUEUE_STORE = "offline_queue";
const CACHE_STORE = "tenant_cache";

export const OFFLINE_QUEUE_EVENT = "mall-digital-offline-queue-changed";

function notifyQueueChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT));
  }
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB tidak tersedia di perangkat ini."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: "clientUuid" });
      }
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE, { keyPath: "cacheKey" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineOperation(
  item: Omit<OfflineQueueItem, "clientUuid" | "createdAt"> & { clientUuid?: string }
): Promise<OfflineQueueItem> {
  const db = await openOfflineDb();
  const entry: OfflineQueueItem = {
    clientUuid: item.clientUuid ?? crypto.randomUUID(),
    tenantId: item.tenantId,
    type: item.type,
    payload: { ...item.payload, clientUuid: item.clientUuid ?? crypto.randomUUID() },
    createdAt: new Date().toISOString(),
  };
  // Pastikan clientUuid di entry dan payload identik untuk idempotency
  entry.payload.clientUuid = entry.clientUuid;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    tx.objectStore(QUEUE_STORE).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyQueueChanged();
  return entry;
}

export async function listOfflineQueue(tenantId?: string): Promise<OfflineQueueItem[]> {
  try {
    const db = await openOfflineDb();
    const rows = await new Promise<OfflineQueueItem[]>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, "readonly");
      const req = tx.objectStore(QUEUE_STORE).getAll();
      req.onsuccess = () => resolve((req.result as OfflineQueueItem[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    const filtered = tenantId ? rows.filter((r) => r.tenantId === tenantId) : rows;
    return filtered.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function removeOfflineQueueItems(clientUuids: string[]): Promise<void> {
  if (clientUuids.length === 0) return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    const store = tx.objectStore(QUEUE_STORE);
    for (const id of clientUuids) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyQueueChanged();
}

export async function clearOfflineStorage(): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([QUEUE_STORE, CACHE_STORE], "readwrite");
      tx.objectStore(QUEUE_STORE).clear();
      tx.objectStore(CACHE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyQueueChanged();
  } catch {
    // Abaikan jika IndexedDB tidak tersedia
  }
}

export async function saveTenantCache<T>(tenantId: string, key: string, data: T): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, "readwrite");
      tx.objectStore(CACHE_STORE).put({
        cacheKey: `${tenantId}:${key}`,
        tenantId,
        data,
        updatedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Abaikan jika IndexedDB tidak tersedia
  }
}

export async function loadTenantCache<T>(tenantId: string, key: string): Promise<T | null> {
  try {
    const db = await openOfflineDb();
    const record = await new Promise<{ data?: T } | undefined>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, "readonly");
      const req = tx.objectStore(CACHE_STORE).get(`${tenantId}:${key}`);
      req.onsuccess = () => resolve(req.result as { data?: T } | undefined);
      req.onerror = () => reject(req.error);
    });
    return record?.data ?? null;
  } catch {
    return null;
  }
}

/**
 * Mengirim antrean offline ke server (/api/sync/offline).
 * tenant_id TIDAK pernah dikirim di payload — server selalu mengambil tenant_id dari sesi login.
 */
export async function syncOfflineQueueNow(): Promise<{
  syncedCount: number;
  remainingCount: number;
  error?: string;
}> {
  const items = await listOfflineQueue();
  if (items.length === 0) {
    return { syncedCount: 0, remainingCount: 0 };
  }

  try {
    const res = await fetch("/api/sync/offline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        operations: items.map((item) => ({
          type: item.type,
          payload: item.payload,
        })),
      }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return {
        syncedCount: 0,
        remainingCount: items.length,
        error: data.error ?? "Gagal menyinkronkan antrean offline.",
      };
    }

    const data: {
      results?: Array<{ clientUuid: string; status: string }>;
    } = await res.json();

    const completedIds = (data.results ?? [])
      .filter((r) =>
        ["created", "updated", "idempotent_replay", "conflict_recorded"].includes(r.status)
      )
      .map((r) => r.clientUuid);

    await removeOfflineQueueItems(completedIds);
    const remaining = await listOfflineQueue();
    return {
      syncedCount: completedIds.length,
      remainingCount: remaining.length,
    };
  } catch {
    return {
      syncedCount: 0,
      remainingCount: items.length,
      error: "Koneksi internet belum tersedia.",
    };
  }
}
