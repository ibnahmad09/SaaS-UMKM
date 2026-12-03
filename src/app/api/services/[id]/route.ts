import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { orderItems, services } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";

const uuidSchema = z.string().uuid("ID layanan tidak valid");

const updateServiceSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  type: z.enum(["kiloan", "satuan", "paket"]).optional(),
  price: z.number().int().min(0).optional(),
  unit: z.string().trim().min(1).max(30).optional(),
  minWeightKg: z.number().positive().nullable().optional(),
  packageContents: z.string().trim().max(300).nullable().optional(),
  standardDurationHours: z.number().int().min(1).max(720).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "detail layanan dan harga",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Layanan tidak ditemukan." }, { status: 404 });
  }

  const row = await auth.session.scope.findById(services, id);
  if (!row) {
    return NextResponse.json({ error: "Layanan tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({
    service: {
      ...row,
      minWeightKg: row.minWeightKg !== null ? Number(row.minWeightKg) : null,
    },
  });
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
    resourceLabel: "perubahan layanan dan harga",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Layanan tidak ditemukan." }, { status: 404 });
  }

  const existing = await auth.session.scope.findById(services, id);
  if (!existing) {
    return NextResponse.json({ error: "Layanan tidak ditemukan." }, { status: 404 });
  }

  const parsed = updateServiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data perubahan layanan tidak valid." },
      { status: 400 }
    );
  }

  const nextType = parsed.data.type ?? existing.type;
  const nextMinWeight =
    parsed.data.minWeightKg !== undefined
      ? parsed.data.minWeightKg
      : existing.minWeightKg !== null
        ? Number(existing.minWeightKg)
        : null;

  if (nextType === "kiloan" && (nextMinWeight === null || nextMinWeight <= 0)) {
    return NextResponse.json(
      { error: "Layanan kiloan wajib memiliki berat minimum lebih dari 0 kg." },
      { status: 400 }
    );
  }

  // Perubahan harga hanya memperbarui tabel services; snapshot harga pada order_items lama tetap utuh (US-5)
  const updatePayload: Record<string, unknown> = {
    updatedAt: new Date(),
  };
  if (parsed.data.name !== undefined) updatePayload.name = parsed.data.name;
  if (parsed.data.type !== undefined) updatePayload.type = parsed.data.type;
  if (parsed.data.price !== undefined) updatePayload.price = parsed.data.price;
  if (parsed.data.unit !== undefined) updatePayload.unit = parsed.data.unit;
  if (nextType === "kiloan" && nextMinWeight !== null) {
    updatePayload.minWeightKg = nextMinWeight.toFixed(2);
  } else if (nextType !== "kiloan") {
    updatePayload.minWeightKg = null;
  }
  if (parsed.data.packageContents !== undefined) {
    updatePayload.packageContents = parsed.data.packageContents;
  }
  if (parsed.data.standardDurationHours !== undefined) {
    updatePayload.standardDurationHours = parsed.data.standardDurationHours;
  }
  if (parsed.data.isActive !== undefined) {
    updatePayload.isActive = parsed.data.isActive;
  }

  const updated = await auth.session.scope.updateById(services, id, updatePayload);
  if (!updated) {
    return NextResponse.json({ error: "Layanan tidak ditemukan." }, { status: 404 });
  }

  return NextResponse.json({
    message: "Layanan berhasil diperbarui. Order lama tetap memakai harga snapshot saat dibuat.",
    service: {
      ...updated,
      minWeightKg: updated.minWeightKg !== null ? Number(updated.minWeightKg) : null,
    },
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
    resourceLabel: "penghapusan layanan",
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Layanan tidak ditemukan." }, { status: 404 });
  }

  const existing = await auth.session.scope.findById(services, id);
  if (!existing) {
    return NextResponse.json({ error: "Layanan tidak ditemukan." }, { status: 404 });
  }

  // F4 & Checklist A5: Layanan yang sudah pernah dipakai order tidak bisa dihapus, hanya dinonaktifkan
  const referencingItems = await auth.session.scope.findMany(
    orderItems,
    eq(orderItems.serviceId, id)
  );

  if (referencingItems.length > 0) {
    return NextResponse.json(
      {
        error:
          "Layanan ini sudah pernah dipakai pada order sehingga tidak dapat dihapus. Silakan nonaktifkan layanan ini.",
        code: "SERVICE_USED_IN_ORDERS",
      },
      { status: 409 }
    );
  }

  await auth.session.scope.deleteById(services, id);
  return NextResponse.json({ message: "Layanan berhasil dihapus." });
}
