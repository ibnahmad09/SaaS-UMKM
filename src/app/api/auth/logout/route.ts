import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  extractTokenFromRequest,
  revokeSessionByToken,
  TENANT_SESSION_COOKIE,
} from "@/lib/auth";

export async function POST(req: Request) {
  const token = extractTokenFromRequest(req, TENANT_SESSION_COOKIE);
  await revokeSessionByToken(token);

  const res = NextResponse.json({ message: "Berhasil keluar. Sesi telah dicabut." });
  clearSessionCookie(res, TENANT_SESSION_COOKIE);
  return res;
}
