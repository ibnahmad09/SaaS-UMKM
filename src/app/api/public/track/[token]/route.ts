import { NextResponse } from "next/server";
import { getPublicOrderByToken } from "@/lib/public-tracking";

export const dynamic = "force-dynamic";

/**
 * Endpoint publik pelacakan order & nota digital (US-8).
 * - Tidak memerlukan login pelanggan
 * - Anti-enumerasi: setiap token palsu / terpotong / 1 karakter berubah -> 404 seragam
 * - Tidak pernah mengembalikan nomor WhatsApp pelanggan, alamat/catatan pribadi, atau daftar order lain
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const payload = await getPublicOrderByToken(token);

  if (!payload) {
    return NextResponse.json(
      {
        error: "Order tidak ditemukan. Periksa kembali tautan atau kode QR pada nota Anda.",
        code: "TRACKING_TOKEN_NOT_FOUND",
      },
      {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  return NextResponse.json(payload, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
