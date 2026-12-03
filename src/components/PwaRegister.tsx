"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, WifiOff } from "lucide-react";
import {
  listOfflineQueue,
  OFFLINE_QUEUE_EVENT,
  syncOfflineQueueNow,
} from "@/lib/offline-store";

export function PwaRegister() {
  const [isOffline, setIsOffline] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const refreshQueueCount = useCallback(async () => {
    const items = await listOfflineQueue();
    setPendingCount(items.length);
  }, []);

  const handleSync = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    setSyncing(true);
    try {
      await syncOfflineQueueNow();
      await refreshQueueCount();
    } finally {
      setSyncing(false);
    }
  }, [refreshQueueCount]);

  useEffect(() => {
    setIsOffline(!navigator.onLine);
    refreshQueueCount();

    const handleOnline = () => {
      setIsOffline(false);
      handleSync();
    };
    const handleOffline = () => setIsOffline(true);
    const handleQueueChanged = () => {
      refreshQueueCount();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, handleQueueChanged);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Abaikan jika browser/mode tidak mendukung SW
      });
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, handleQueueChanged);
    };
  }, [handleSync, refreshQueueCount]);

  if (!isOffline && pendingCount === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`text-white text-xs font-medium px-4 py-2 flex flex-wrap items-center justify-center gap-3 print:hidden ${
        isOffline ? "bg-amber-700" : "bg-teal-800"
      }`}
    >
      <span className="inline-flex items-center gap-1.5">
        {isOffline && <WifiOff className="w-3.5 h-3.5" />}
        {isOffline
          ? "Mode Offline — Order baru & perubahan status disimpan lokal ke antrean sinkronisasi."
          : "Koneksi kembali — antrean offline siap disinkronkan."}
      </span>
      <span className="px-2 py-0.5 rounded-full bg-black/20 font-bold">
        {pendingCount} item belum tersinkron
      </span>
      {!isOffline && pendingCount > 0 && (
        <button
          type="button"
          disabled={syncing}
          onClick={handleSync}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-teal-900 font-semibold hover:bg-teal-50 disabled:opacity-60"
        >
          <RefreshCw className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Menyinkronkan..." : "Sinkronkan Sekarang"}
        </button>
      )}
    </div>
  );
}
