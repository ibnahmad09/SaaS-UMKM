import type { OrderStatus, TenantRoleName } from "@/db/schema";

export const PRODUCTION_STAGES: readonly OrderStatus[] = [
  "diterima",
  "dicuci",
  "dikeringkan",
  "disetrika",
  "siap_diambil",
  "sudah_diambil",
] as const;

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  diterima: "Diterima",
  dicuci: "Dicuci",
  dikeringkan: "Dikeringkan",
  disetrika: "Disetrika",
  siap_diambil: "Siap Diambil",
  sudah_diambil: "Sudah Diambil",
  dibatalkan: "Dibatalkan",
};

export function getStageIndex(status: OrderStatus): number {
  return PRODUCTION_STAGES.indexOf(status);
}

export function getNextPrimaryStatus(current: OrderStatus): OrderStatus | null {
  const idx = getStageIndex(current);
  if (idx < 0 || idx >= PRODUCTION_STAGES.length - 1) return null;
  return PRODUCTION_STAGES[idx + 1];
}

export function getAllowedForwardTargets(current: OrderStatus): OrderStatus[] {
  switch (current) {
    case "diterima":
      return ["dicuci"];
    case "dicuci":
      return ["dikeringkan"];
    case "dikeringkan":
      // PRD F6: Layanan tanpa setrika boleh melewati status disetrika
      return ["disetrika", "siap_diambil"];
    case "disetrika":
      return ["siap_diambil"];
    case "siap_diambil":
      return ["sudah_diambil"];
    default:
      return [];
  }
}

export function isBackwardTransition(from: OrderStatus, to: OrderStatus): boolean {
  const fromIdx = getStageIndex(from);
  const toIdx = getStageIndex(to);
  return fromIdx >= 0 && toIdx >= 0 && toIdx < fromIdx;
}

export interface StatusTransitionValidationResult {
  ok: boolean;
  status?: number;
  code?: string;
  error?: string;
  requiresUnpaidConfirmationRecord?: boolean;
}

export function validateStatusTransition(params: {
  fromStatus: OrderStatus;
  toStatus: OrderStatus;
  role: TenantRoleName;
  remainingBalance: number;
  reason?: string | null;
  confirmUnpaidPickup?: boolean;
}): StatusTransitionValidationResult {
  const { fromStatus, toStatus, role, remainingBalance, confirmUnpaidPickup } = params;
  const reason = params.reason?.trim() ?? "";

  if (fromStatus === toStatus) {
    return {
      ok: false,
      status: 400,
      code: "SAME_STATUS",
      error: `Order sudah berada pada status "${ORDER_STATUS_LABELS[toStatus]}".`,
    };
  }

  if (fromStatus === "dibatalkan") {
    return {
      ok: false,
      status: 400,
      code: "ORDER_CANCELLED",
      error: "Order yang sudah dibatalkan tidak dapat diubah statusnya.",
    };
  }

  // Pembatalan order (PRD F2: hanya Owner & Kasir)
  if (toStatus === "dibatalkan") {
    if (role === "staf_produksi") {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN_CANCEL_ORDER",
        error: "Staf produksi tidak diperbolehkan membatalkan order.",
      };
    }
    if (fromStatus === "sudah_diambil") {
      return {
        ok: false,
        status: 400,
        code: "CANNOT_CANCEL_COMPLETED",
        error: "Order yang sudah diambil tidak dapat dibatalkan.",
      };
    }
    return { ok: true };
  }

  // Cek apakah mundur status
  if (isBackwardTransition(fromStatus, toStatus)) {
    // PRD §7: Status tidak boleh mundur kecuali oleh owner dengan alasan tercatat
    if (role !== "owner") {
      return {
        ok: false,
        status: 403,
        code: "OWNER_ONLY_BACKWARD_STATUS",
        error: "Hanya Pemilik (Owner) yang dapat memundurkan status cucian dengan alasan tercatat.",
      };
    }
    if (reason.length < 3) {
      return {
        ok: false,
        status: 400,
        code: "BACKWARD_REASON_REQUIRED",
        error: "Memundurkan status cucian wajib menyertakan alasan yang jelas (minimal 3 karakter).",
      };
    }
    return { ok: true };
  }

  // Transisi maju harus mengikuti alur sah (atau melewati disetrika dari dikeringkan)
  const allowedForward = getAllowedForwardTargets(fromStatus);
  if (!allowedForward.includes(toStatus)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_STATUS_TRANSITION",
      error: `Transisi dari "${ORDER_STATUS_LABELS[fromStatus]}" ke "${ORDER_STATUS_LABELS[toStatus]}" tidak diperbolehkan.`,
    };
  }

  // PRD F6 & US-7: Status sudah_diambil hanya bisa dicapai setelah lunas,
  // atau dengan konfirmasi eksplisit kasir/owner yang tercatat.
  if (toStatus === "sudah_diambil" && remainingBalance > 0) {
    if (role === "staf_produksi") {
      return {
        ok: false,
        status: 403,
        code: "STAF_UNPAID_PICKUP_FORBIDDEN",
        error:
          "Order belum lunas. Hanya Kasir atau Pemilik yang dapat memproses pengambilan order belum lunas.",
      };
    }
    if (!confirmUnpaidPickup || reason.length < 3) {
      return {
        ok: false,
        status: 409,
        code: "UNPAID_PICKUP_CONFIRMATION_REQUIRED",
        error:
          "Order masih memiliki sisa tagihan. Lunasi terlebih dahulu atau berikan konfirmasi eksplisit beserta alasan pengambilan belum lunas.",
      };
    }
    return { ok: true, requiresUnpaidConfirmationRecord: true };
  }

  return { ok: true };
}
