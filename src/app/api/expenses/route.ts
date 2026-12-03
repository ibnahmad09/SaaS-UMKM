import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { expenses } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";

const createExpenseSchema = z.object({
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD"),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().max(250).optional(),
  amount: z.number().int().positive("Nominal pengeluaran harus lebih dari 0"),
});

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  // F2 & Checklist A2: Hanya owner yang boleh mengakses pengeluaran (kasir & staf produksi -> 403)
  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "data pengeluaran",
  });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = await db
    .select()
    .from(expenses)
    .where(auth.session.scope.whereTenant(expenses))
    .orderBy(desc(expenses.expenseDate));

  return NextResponse.json({ expenses: rows });
}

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
    resourceLabel: "pencatatan pengeluaran",
  });
  if (!auth.ok) return auth.response;

  const parsed = createExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data pengeluaran tidak valid." },
      { status: 400 }
    );
  }

  const created = await auth.session.scope.insert(expenses, {
    expenseDate: parsed.data.expenseDate,
    category: parsed.data.category,
    description: parsed.data.description ?? "",
    amount: parsed.data.amount,
    recordedBy: auth.session.userId,
  });

  return NextResponse.json({ expense: created }, { status: 201 });
}
