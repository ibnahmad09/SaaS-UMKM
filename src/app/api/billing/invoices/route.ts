import crypto from "crypto";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { invoices, subscriptions } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { getCurrentPeriodUtc, PLAN_LIMITS } from "@/lib/plans";

const createInvoiceSchema = z.object({
  targetPlan: z.enum(["dasar", "tumbuh", "pro"], {
    errorMap: () => ({ message: "Pilih paket berbayar: dasar, tumbuh, atau pro." }),
  }),
  manualPaymentMethod: z.enum(["transfer", "qris_statis"]),
  transferProofUrl: z.string().trim().max(500).nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "daftar invoice langganan",
  });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = await db
    .select()
    .from(invoices)
    .where(auth.session.scope.whereTenant(invoices))
    .orderBy(desc(invoices.createdAt));

  return NextResponse.json({ invoices: rows });
}

/**
 * Owner mengajukan invoice langganan manual (transfer / QRIS statis).
 * Status awal selalu 'menunggu'; paket belum aktif sampai dikonfirmasi oleh Admin Platform.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const clientTenantErr = rejectClientTenantIdParam(req, body);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "pembuatan invoice langganan",
    allowWhenModuleInactive: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = createInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data invoice tidak valid." },
      { status: 400 }
    );
  }

  const db = getDb();
  const now = new Date();
  const dueAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const planSpec = PLAN_LIMITS[parsed.data.targetPlan];

  const existingSubs = await db
    .select()
    .from(subscriptions)
    .where(auth.session.scope.whereTenant(subscriptions))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);

  let subscriptionId = existingSubs[0]?.id;
  if (!subscriptionId) {
    const createdSub = await auth.session.scope.insert(subscriptions, {
      tier: parsed.data.targetPlan,
      startsAt: now,
      endsAt: null,
      status: "aktif",
    });
    subscriptionId = createdSub.id;
  }

  const periodTag = getCurrentPeriodUtc(now).replace("-", "");
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  const invoiceNumber = `INV-${periodTag}-${suffix}`;

  const created = await auth.session.scope.insert(invoices, {
    subscriptionId,
    invoiceNumber,
    amount: planSpec.priceIdr,
    manualPaymentMethod: parsed.data.manualPaymentMethod,
    status: "menunggu",
    transferProofUrl: parsed.data.transferProofUrl ?? null,
    targetPlan: parsed.data.targetPlan,
    dueAt,
    notes: parsed.data.notes ?? null,
  });

  return NextResponse.json(
    {
      message:
        "Invoice langganan berhasil diterbitkan (status: menunggu). Paket akan aktif setelah pembayaran manual dikonfirmasi oleh Admin Platform.",
      invoice: created,
    },
    { status: 201 }
  );
}
