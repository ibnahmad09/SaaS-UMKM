import { and, eq, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { getDb, type AppDb } from "@/db";

export interface TenantScopedTable extends PgTable {
  id: PgColumn;
  tenantId: PgColumn;
}

export interface TenantIdentity {
  readonly tenantId: string;
  readonly userId: string;
}

/**
 * Lapisan akses data terikat tenant (Tenant-Scoped Data Access Layer).
 *
 * Aturan keras:
 * 1. `tenantId` hanya berasal dari sesi login dan dibekukan dalam closure.
 * 2. Tidak ada opsi untuk menonaktifkan filter tenant dari kode fitur.
 * 3. Setiap SELECT / UPDATE / DELETE otomatis menyaring `tenant_id = session.tenantId`.
 * 4. Setiap INSERT / UPDATE menimpa / membuang `tenantId` dari payload agar tidak bisa dimanipulasi.
 */
export function createTenantScope(identity: TenantIdentity, dbInstance?: AppDb) {
  if (!identity.tenantId) {
    throw new Error("Tenant scope membutuhkan tenantId yang sah dari sesi login.");
  }

  const lockedTenantId = identity.tenantId;
  const db = dbInstance ?? getDb();

  function whereTenant<T extends TenantScopedTable>(table: T, extra?: SQL): SQL {
    const base = eq(table.tenantId, lockedTenantId);
    return extra ? and(base, extra)! : base;
  }

  function stripTenantId<T extends Record<string, unknown>>(payload: T): Omit<T, "tenantId" | "tenant_id"> {
    const cleaned = { ...payload };
    delete (cleaned as Record<string, unknown>).tenantId;
    delete (cleaned as Record<string, unknown>).tenant_id;
    return cleaned as Omit<T, "tenantId" | "tenant_id">;
  }

  const scope = {
    get tenantId(): string {
      return lockedTenantId;
    },

    whereTenant,

    async findMany<T extends TenantScopedTable>(
      table: T,
      extraWhere?: SQL
    ): Promise<Array<T["$inferSelect"]>> {
      const rows = await (db as unknown as {
        select: () => {
          from: (t: T) => { where: (w: SQL) => Promise<Array<T["$inferSelect"]>> };
        };
      })
        .select()
        .from(table)
        .where(whereTenant(table, extraWhere));
      return rows;
    },

    async findById<T extends TenantScopedTable>(
      table: T,
      id: string
    ): Promise<T["$inferSelect"] | null> {
      const rows = await (db as unknown as {
        select: () => {
          from: (t: T) => {
            where: (w: SQL) => { limit: (n: number) => Promise<Array<T["$inferSelect"]>> };
          };
        };
      })
        .select()
        .from(table)
        .where(whereTenant(table, eq(table.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },

    async insert<T extends TenantScopedTable>(
      table: T,
      values: Omit<T["$inferInsert"], "tenantId"> & Record<string, unknown>
    ): Promise<T["$inferSelect"]> {
      const safeValues = {
        ...stripTenantId(values),
        tenantId: lockedTenantId,
      };
      const rows = await (db as unknown as {
        insert: (t: T) => {
          values: (v: Record<string, unknown>) => {
            returning: () => Promise<Array<T["$inferSelect"]>>;
          };
        };
      })
        .insert(table)
        .values(safeValues)
        .returning();
      return rows[0];
    },

    async updateById<T extends TenantScopedTable>(
      table: T,
      id: string,
      values: Partial<Omit<T["$inferInsert"], "tenantId" | "id">> & Record<string, unknown>
    ): Promise<T["$inferSelect"] | null> {
      const safeValues = stripTenantId(values);
      delete (safeValues as Record<string, unknown>).id;

      const rows = await (db as unknown as {
        update: (t: T) => {
          set: (v: Record<string, unknown>) => {
            where: (w: SQL) => { returning: () => Promise<Array<T["$inferSelect"]>> };
          };
        };
      })
        .update(table)
        .set(safeValues)
        .where(whereTenant(table, eq(table.id, id)))
        .returning();
      return rows[0] ?? null;
    },

    async deleteById<T extends TenantScopedTable>(
      table: T,
      id: string
    ): Promise<T["$inferSelect"] | null> {
      const rows = await (db as unknown as {
        delete: (t: T) => {
          where: (w: SQL) => { returning: () => Promise<Array<T["$inferSelect"]>> };
        };
      })
        .delete(table)
        .where(whereTenant(table, eq(table.id, id)))
        .returning();
      return rows[0] ?? null;
    },
  };

  return Object.freeze(scope);
}

export type TenantScope = ReturnType<typeof createTenantScope>;
