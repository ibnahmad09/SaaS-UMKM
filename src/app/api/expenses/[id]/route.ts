import { NextResponse } from "next/server";
import { z } from "zod";
import { expenses } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";

const uuidSchema = z.string().uuid();
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const updateExpenseSchema = z.object({
  expenseDate: z.string().regex(dateRegex, "Format tanggal harus YYYY-MM-DD").optional(),
  category: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(250).optional(),
  amount: z.number().int().positive("Nominal pengeluaran harus lebih dari 0").optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "detail pengeluaran",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Pengeluaran tidak ditemukan." }, { status: 404 });
  }

  const row = await auth.session.scope.findById(expenses, id);
  if (!row) {
    return NextResponse.json({ error: "Pengeluaran tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ expense: row });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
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
    resourceLabel: "perubahan pengeluaran",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Pengeluaran tidak ditemukan." }, { status: 404 });
  }

  const parsed = updateExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data perubahan pengeluaran tidak valid." },
      { status: 400 }
    );
  }

  const updatePayload: Record<string, unknown> = {};
  if (parsed.data.expenseDate !== undefined) updatePayload.expenseDate = parsed.data.expenseDate;
  if (parsed.data.category !== undefined) updatePayload.category = parsed.data.category;
  if (parsed.data.description !== undefined) updatePayload.description = parsed.data.description;
  if (parsed.data.amount !== undefined) updatePayload.amount = parsed.data.amount;

  const updated = await auth.session.scope.updateById(expenses, id, updatePayload);
  if (!updated) {
    return NextResponse.json({ error: "Pengeluaran tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({
    message: "Pengeluaran berhasil diperbarui.",
    expense: updated,
  });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "penghapusan pengeluaran",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Pengeluaran tidak ditemukan." }, { status: 404 });
  }

  const deleted = await auth.session.scope.deleteById(expenses, id);
  if (!deleted) {
    return NextResponse.json({ error: "Pengeluaran tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({ message: "Pengeluaran berhasil dihapus." });
}
