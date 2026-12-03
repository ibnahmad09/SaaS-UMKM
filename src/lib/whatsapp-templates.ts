import type { OrderStatus } from "@/db/schema";
import { ORDER_STATUS_LABELS } from "./order-status";

export type WhatsappTemplateType =
  | "order_diterima"
  | "siap_diambil"
  | "pengingat_belum_lunas";

export const WHATSAPP_TEMPLATE_LABELS: Record<WhatsappTemplateType, string> = {
  order_diterima: "Order Diterima",
  siap_diambil: "Siap Diambil",
  pengingat_belum_lunas: "Pengingat Belum Lunas / Ambil",
};

export interface WhatsappTemplateInput {
  templateType: WhatsappTemplateType;
  customerName: string;
  customerWhatsappNormalized: string;
  businessName: string;
  orderNumber: string;
  currentStatus: OrderStatus;
  total: number;
  remainingBalance: number;
  estimatedCompletionAt: Date | string | null;
  trackingUrl: string;
}

function formatRupiahPlain(amount: number): string {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(amount);
}

function formatEstimateId(value: Date | string | null): string {
  if (!value) return "-";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Menyusun pesan WhatsApp satu-ketuk (MVP, PRD §8).
 * PENTING: Aplikasi tidak mengirim pesan otomatis — hanya menyiapkan tautan wa.me
 * agar kasir menekan kirim sendiri di aplikasi WhatsApp.
 */
export function buildWhatsappOneTap(input: WhatsappTemplateInput): {
  message: string;
  waMeUrl: string;
} {
  const totalStr = formatRupiahPlain(input.total);
  const sisaStr = formatRupiahPlain(input.remainingBalance);
  const estStr = formatEstimateId(input.estimatedCompletionAt);
  const statusLabel = ORDER_STATUS_LABELS[input.currentStatus];

  let message: string;
  switch (input.templateType) {
    case "order_diterima":
      message = `Halo Kak ${input.customerName}, cucian order ${input.orderNumber} di ${input.businessName} sudah kami terima. Total Rp${totalStr}, sisa bayar Rp${sisaStr}. Estimasi selesai: ${estStr} WIB. Cek status: ${input.trackingUrl}. Terima kasih.`;
      break;
    case "siap_diambil":
      message = `Halo Kak ${input.customerName}, cucian order ${input.orderNumber} di ${input.businessName} sudah siap diambil. Total Rp${totalStr}, sisa bayar Rp${sisaStr}. Cek status: ${input.trackingUrl}. Terima kasih.`;
      break;
    case "pengingat_belum_lunas":
      message = `Halo Kak ${input.customerName}, pengingat untuk cucian order ${input.orderNumber} di ${input.businessName} (status: ${statusLabel}). Total Rp${totalStr}, sisa bayar Rp${sisaStr}. Cek status & nota: ${input.trackingUrl}. Terima kasih.`;
      break;
  }

  const waMeUrl = `https://wa.me/${input.customerWhatsappNormalized}?text=${encodeURIComponent(
    message
  )}`;

  return { message, waMeUrl };
}
