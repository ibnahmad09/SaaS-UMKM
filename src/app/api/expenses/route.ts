import { and, desc, eq, gte, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { expenses, users } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const createExpenseSchema = z.object({
  expenseDate: z.string().regex(dateRegex, "Format tanggal harus YYYY-MM-DD"),
  category: z.string().trim().min(2, "Kategori minimal 2 karakter").max(80),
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

  const url = new URL(req.url);
  const dateParam = url.searchParams.get("date")?.trim();
  const fromParam = url.searchParams.get("from")?.trim();
  const toParam = url.searchParams.get("to")?.trim();

  const conditions = [auth.session.scope.whereTenant(expenses)];
  if (dateParam) {
    if (!dateRegex.test(dateParam)) {
      return NextResponse.json({ error: "Format parameter date harus YYYY-MM-DD." }, { status: 400 });
    }
    conditions.push(eq(expenses.expenseDate, dateParam));
  } else {
    if (fromParam) {
      if (!dateRegex.test(fromParam)) {
        return NextResponse.json({ error: "Format parameter from harus YYYY-MM-DD." }, { status: 400 });
      }
      conditions.push(gte(expenses.expenseDate, fromParam));
    }
    if (toParam) {
      if (!dateRegex.test(toParam)) {
        return NextResponse.json({ error: "Format parameter to harus YYYY-MM-DD." }, { status: 400 });
      }
      conditions.push(lte(expenses.expenseDate, toParam));
    }
  }

  const db = getDb();
  const rows = await db
    .select({
      id: expenses.id,
      tenantId: expenses.tenantId,
      expenseDate: expenses.expenseDate,
      category: expenses.category,
      description: expenses.description,
      amount: expenses.amount,
      recordedBy: expenses.recordedBy,
      recordedByName: users.name,
      createdAt: expenses.createdAt,
    })
    .from(expenses)
    .innerJoin(
      users,
      and(eq(expenses.recordedBy, users.id), eq(expenses.tenantId, users.tenantId))
    )
    .where(and(...conditions))
    .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt));

  const totalAmount = rows.reduce((sum, r) => sum + r.amount, 0);

  return NextResponse.json({ expenses: rows, totalAmount });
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

  return NextResponse.json(
    {
      message: "Pengeluaran harian berhasil dicatat.",
      expense: {
        ...created,
        recordedByName: auth.session.userName,
      },
    },
    { status: 201 }
  );
}
