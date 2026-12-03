import type { OperatingHours, OrderStatus } from "@/db/schema";

const DAY_INDEX_TO_ID = [
  "minggu",
  "senin",
  "selasa",
  "rabu",
  "kamis",
  "jumat",
  "sabtu",
] as const;

export const DEFAULT_TZ_OFFSET_MINUTES = 420; // WIB (UTC+7)

export function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) {
    return 8 * 60;
  }
  return Math.min(23 * 60 + 59, Math.max(0, h * 60 + m));
}

function getNormalizedOperatingConfig(hours?: OperatingHours | null) {
  const openMinutes = parseTimeToMinutes(hours?.open ?? "08:00");
  const rawClose = parseTimeToMinutes(hours?.close ?? "20:00");
  const closeMinutes = rawClose > openMinutes ? rawClose : 20 * 60;
  const openDays = new Set(
    (hours?.days?.length ? hours.days : ["senin", "selasa", "rabu", "kamis", "jumat", "sabtu"]).map(
      (d) => d.trim().toLowerCase()
    )
  );
  const tzOffsetMinutes =
    typeof hours?.timezoneOffsetMinutes === "number"
      ? hours.timezoneOffsetMinutes
      : DEFAULT_TZ_OFFSET_MINUTES;

  return { openMinutes, closeMinutes, openDays, tzOffsetMinutes };
}

/**
 * Menghitung estimasi selesai order:
 *   raw = waktu penerimaan + durasi layanan terlama (jam)
 * lalu disesuaikan agar tidak jatuh di luar jam buka atau di hari libur outlet.
 *
 * Jika jatuh sebelum jam buka di hari operasional -> digeser ke jam buka hari itu.
 * Jika jatuh setelah jam tutup atau di hari tutup -> digeser ke jam buka hari operasional berikutnya.
 * Hasil selalu dikembalikan dalam UTC Date.
 */
export function calculateEstimatedCompletion(
  receivedAtUtc: Date,
  maxDurationHours: number,
  operatingHours?: OperatingHours | null
): Date {
  const { openMinutes, closeMinutes, openDays, tzOffsetMinutes } =
    getNormalizedOperatingConfig(operatingHours);

  const safeHours = Math.max(1, maxDurationHours);
  const rawUtcMs = receivedAtUtc.getTime() + safeHours * 60 * 60 * 1000;
  const offsetMs = tzOffsetMinutes * 60 * 1000;

  // Geser ke wall-clock lokal outlet lalu baca dengan UTC getter agar deterministik di semua timezone server
  const local = new Date(rawUtcMs + offsetMs);

  const setLocalTime = (d: Date, minutesOfDay: number) => {
    const hh = Math.floor(minutesOfDay / 60);
    const mm = minutesOfDay % 60;
    d.setUTCHours(hh, mm, 0, 0);
  };

  for (let i = 0; i < 14; i++) {
    const dayName = DAY_INDEX_TO_ID[local.getUTCDay()];
    const currentMinutes = local.getUTCHours() * 60 + local.getUTCMinutes();

    if (openDays.has(dayName)) {
      if (currentMinutes < openMinutes) {
        setLocalTime(local, openMinutes);
        return new Date(local.getTime() - offsetMs);
      }
      if (currentMinutes <= closeMinutes) {
        return new Date(local.getTime() - offsetMs);
      }
    }

    // Lewat jam tutup atau hari tutup -> maju ke hari berikutnya pada jam buka
    local.setUTCDate(local.getUTCDate() + 1);
    setLocalTime(local, openMinutes);
  }

  return new Date(local.getTime() - offsetMs);
}

/**
 * Memeriksa apakah sebuah waktu UTC berada di dalam hari & jam operasional outlet.
 */
export function isWithinOperatingHours(
  dateUtc: Date,
  operatingHours?: OperatingHours | null
): boolean {
  const { openMinutes, closeMinutes, openDays, tzOffsetMinutes } =
    getNormalizedOperatingConfig(operatingHours);

  const local = new Date(dateUtc.getTime() + tzOffsetMinutes * 60 * 1000);
  const dayName = DAY_INDEX_TO_ID[local.getUTCDay()];
  if (!openDays.has(dayName)) return false;

  const currentMinutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  return currentMinutes >= openMinutes && currentMinutes <= closeMinutes;
}

/**
 * Mengembalikan tanggal lokal outlet dalam format YYYYMMDD (untuk nomor urut harian order per tenant).
 */
export function getLocalDateKey(
  dateUtc: Date,
  operatingHours?: OperatingHours | null
): string {
  const tzOffsetMinutes =
    typeof operatingHours?.timezoneOffsetMinutes === "number"
      ? operatingHours.timezoneOffsetMinutes
      : DEFAULT_TZ_OFFSET_MINUTES;
  const local = new Date(dateUtc.getTime() + tzOffsetMinutes * 60 * 1000);
  const y = local.getUTCFullYear();
  const m = String(local.getUTCMonth() + 1).padStart(2, "0");
  const d = String(local.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

/**
 * Mengembalikan tanggal lokal outlet dalam format YYYY-MM-DD.
 */
export function getLocalDateIso(
  dateUtc: Date,
  operatingHours?: OperatingHours | null
): string {
  const key = getLocalDateKey(dateUtc, operatingHours);
  return `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
}

/**
 * Mengembalikan rentang UTC [startUtc, endUtc) untuk satu hari lokal outlet (YYYY-MM-DD).
 */
export function getLocalDayUtcRange(
  dateIso: string,
  operatingHours?: OperatingHours | null
): { startUtc: Date; endUtc: Date } {
  const tzOffsetMinutes =
    typeof operatingHours?.timezoneOffsetMinutes === "number"
      ? operatingHours.timezoneOffsetMinutes
      : DEFAULT_TZ_OFFSET_MINUTES;
  const [y, m, d] = dateIso.split("-").map(Number);
  const offsetMs = tzOffsetMinutes * 60 * 1000;
  const startUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - offsetMs;
  const endUtcMs = startUtcMs + 24 * 60 * 60 * 1000;
  return {
    startUtc: new Date(startUtcMs),
    endUtc: new Date(endUtcMs),
  };
}

/**
 * Penanda terlambat (PRD F6 & US-6):
 * Order terlambat bila waktu sekarang melewati estimasi selesai dan status belum siap_diambil / sudah_diambil / dibatalkan.
 */
export function isOrderLate(
  order: { estimatedCompletionAt: Date | string | null; currentStatus: OrderStatus },
  now: Date = new Date()
): boolean {
  if (!order.estimatedCompletionAt) return false;
  if (
    order.currentStatus === "siap_diambil" ||
    order.currentStatus === "sudah_diambil" ||
    order.currentStatus === "dibatalkan"
  ) {
    return false;
  }
  const est =
    order.estimatedCompletionAt instanceof Date
      ? order.estimatedCompletionAt
      : new Date(order.estimatedCompletionAt);
  return now.getTime() > est.getTime();
}
