import { NextResponse } from "next/server";
import { requirePlatformAdminAuth } from "@/lib/auth";

export async function GET(req: Request) {
  const auth = await requirePlatformAdminAuth(req);
  if (!auth.ok) return auth.response;

  return NextResponse.json({ admin: auth.admin });
}
