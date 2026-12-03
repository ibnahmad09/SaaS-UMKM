import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createTenantSessionRecord,
  rejectClientTenantIdParam,
  setSessionCookie,
  TENANT_SESSION_COOKIE,
} from "@/lib/auth";
import { OnboardingError, onboardTenant } from "@/lib/tenant-onboarding";

const registerSchema = z.object({
  businessName: z.string().trim().min(2, "Nama usaha minimal 2 karakter").max(120),
  city: z.string().trim().min(2, "Kota minimal 2 karakter").max(80),
  ownerName: z.string().trim().min(2, "Nama pemilik minimal 2 karakter").max(100),
  businessWhatsapp: z.string().trim().min(9, "Nomor WhatsApp bisnis wajib diisi"),
  password: z.string().min(6, "Kata sandi minimal 6 karakter").max(100),
  address: z.string().trim().max(300).optional(),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format permintaan JSON tidak valid." }, { status: 400 });
  }

  const clientTenantErr = rejectClientTenantIdParam(req, body);
  if (clientTenantErr) return clientTenantErr;

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Data pendaftaran tidak valid.",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  try {
    const result = await onboardTenant({
      businessName: parsed.data.businessName,
      city: parsed.data.city,
      ownerName: parsed.data.ownerName,
      businessWhatsapp: parsed.data.businessWhatsapp,
      password: parsed.data.password,
      address: parsed.data.address,
      initialAccess: "trial_14",
    });

    const session = await createTenantSessionRecord({
      userId: result.owner.id,
      tenantId: result.tenant.id,
    });

    const res = NextResponse.json(
      {
        message: "Pendaftaran berhasil. Trial 14 hari aktif — silakan lengkapi layanan pertama Anda.",
        tenant: {
          id: result.tenant.id,
          businessName: result.tenant.businessName,
          city: result.tenant.city,
          ownerName: result.tenant.ownerName,
          businessWhatsapp: result.tenant.businessWhatsappNormalized,
          plan: result.tenant.plan,
          status: result.tenant.status,
          trialEndsAt: result.tenant.trialEndsAt,
          pilotFlag: result.tenant.pilotFlag,
        },
        user: result.owner,
        sessionToken: session.token,
      },
      { status: 201 }
    );

    setSessionCookie(res, TENANT_SESSION_COOKIE, session.token, session.expiresAt);
    return res;
  } catch (err) {
    if (err instanceof OnboardingError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          existingTenantName: err.existingTenantName,
        },
        { status: err.status }
      );
    }
    console.error("Register error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat mendaftarkan usaha." },
      { status: 500 }
    );
  }
}
