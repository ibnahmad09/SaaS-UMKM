import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  clearSessionCookie,
  extractTokenFromRequest,
  recordAdminAuditLog,
  resolvePlatformAdminSessionByToken,
  revokeSessionByToken,
} from "@/lib/auth";

export async function POST(req: Request) {
  const token = extractTokenFromRequest(req, ADMIN_SESSION_COOKIE);
  const admin = await resolvePlatformAdminSessionByToken(token);
  if (admin) {
    await recordAdminAuditLog({
      adminActorId: admin.adminId,
      action: "admin_logout",
      reason: "Logout Admin Platform",
    });
  }
  await revokeSessionByToken(token);

  const res = NextResponse.json({ message: "Berhasil keluar dari Admin Platform." });
  clearSessionCookie(res, ADMIN_SESSION_COOKIE);
  return res;
}
