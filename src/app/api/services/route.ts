import { and, asc, eq, ilike } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { orderItems, services } from "@/db/schema";
import { rejectClientTenantIdParam, requireTenantAuth } from "@/lib/auth";
import { DEFAULT_LAUNDRY_SERVICE_PRESETS } from "@/lib/tenant-onboarding";

const createServiceSchema = z
  .object({
    name: z.string().trim().min(2, "Nama layanan minimal 2 karakter").max(120),
    type: z.enum(["kiloan", "satuan", "paket"]),
    price: z.number().int("Harga harus bilangan bulat Rupiah").min(0, "Harga tidak boleh negatif"),
    unit: z.string().trim().min(1, "Satuan wajib diisi").max(30),
    minWeightKg: z.number().positive("Berat minimum harus lebih dari 0").nullable().optional(),
    packageContents: z.string().trim().max(300).nullable().optional(),
    standardDurationHours: z
      .number()
      .int()
      .min(1, "Durasi pengerjaan minimal 1 jam")
      .max(720),
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === "kiloan" && (data.minWeightKg === undefined || data.minWeightKg === null || data.minWeightKg <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["minWeightKg"],
        message: "Layanan kiloan wajib memiliki berat minimum (kg) lebih dari 0.",
      });
    }
  });

const presetRequestSchema = z.object({
  usePresets: z.literal(true),
});

export async function GET(req: Request) {
  const clientTenantErr = rejectClientTenantIdParam(req);
  if (clientTenantErr) return clientTenantErr;

  // US-2: Staf produksi tidak boleh mengakses pengaturan layanan & harga
  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner", "kasir"],
    resourceLabel: "daftar layanan dan harga",
  });
  if (!auth.ok) return auth.response;

  const { session } = auth;
  const url = new URL(req.url);
  const includeInactive = url.searchParams.get("includeInactive") === "true";
  const search = url.searchParams.get("q")?.trim();
  const limitParam = Number(url.searchParams.get("limit") ?? "100");
  const offsetParam = Number(url.searchParams.get("offset") ?? "0");
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 100) : 100;
  const offset = Number.isFinite(offsetParam) ? Math.max(offsetParam, 0) : 0;

  const db = getDb();
  const conditions = [session.scope.whereTenant(services)];
  if (!includeInactive) {
    conditions.push(eq(services.isActive, true));
  }
  if (search) {
    conditions.push(ilike(services.name, `%${search}%`));
  }

  const rows = await db
    .select()
    .from(services)
    .where(and(...conditions))
    .orderBy(asc(services.createdAt))
    .limit(limit)
    .offset(offset);

  // Hitung apakah layanan sudah pernah dipakai order (agar UI tahu tidak bisa dihapus, hanya nonaktif)
  const usedItems = await session.scope.findMany(orderItems);
  const usedServiceIds = new Set(usedItems.map((item) => item.serviceId));

  return NextResponse.json({
    services: rows.map((row) => ({
      ...row,
      minWeightKg: row.minWeightKg !== null ? Number(row.minWeightKg) : null,
      usedInOrder: usedServiceIds.has(row.id),
    })),
  });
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

  // F2: Hanya Owner yang boleh mengubah/membuat layanan dan harga
  const auth = await requireTenantAuth(req, {
    allowedRoles: ["owner"],
    resourceLabel: "pengaturan layanan dan harga",
  });
  if (!auth.ok) return auth.response;

  const presetCheck = presetRequestSchema.safeParse(body);
  if (presetCheck.success) {
    const existing = await auth.session.scope.findMany(services);
    const existingNames = new Set(existing.map((s) => s.name.toLowerCase()));
    const created = [];
    for (const preset of DEFAULT_LAUNDRY_SERVICE_PRESETS) {
      if (existingNames.has(preset.name.toLowerCase())) continue;
      const row = await auth.session.scope.insert(services, {
        name: preset.name,
        type: preset.type,
        price: preset.price,
        unit: preset.unit,
        minWeightKg: preset.minWeightKg,
        packageContents: preset.packageContents,
        standardDurationHours: preset.standardDurationHours,
        isActive: true,
      });
      created.push({
        ...row,
        minWeightKg: row.minWeightKg !== null ? Number(row.minWeightKg) : null,
      });
    }
    return NextResponse.json(
      {
        message: `${created.length} layanan bawaan berhasil ditambahkan.`,
        services: created,
      },
      { status: 201 }
    );
  }

  const parsed = createServiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Data layanan tidak valid.",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const created = await auth.session.scope.insert(services, {
    name: data.name,
    type: data.type,
    price: data.price,
    unit: data.unit,
    minWeightKg: data.type === "kiloan" && data.minWeightKg ? data.minWeightKg.toFixed(2) : null,
    packageContents: data.type === "paket" ? (data.packageContents ?? null) : null,
    standardDurationHours: data.standardDurationHours,
    isActive: data.isActive ?? true,
  });

  return NextResponse.json(
    {
      message: "Layanan berhasil ditambahkan.",
      service: {
        ...created,
        minWeightKg: created.minWeightKg !== null ? Number(created.minWeightKg) : null,
      },
    },
    { status: 201 }
  );
}
