import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import * as schema from "./schema";

export type AppDb = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

interface DbState {
  db: AppDb;
  driver: "pg" | "pglite";
  url: string;
  pool?: Pool;
  pglite?: PGlite;
}

const globalForDb = globalThis as unknown as {
  __saasUmkmDbState?: DbState;
};

export function resolveDatabaseUrl(): string {
  const configured = process.env.DATABASE_URL?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    return "pglite://memory";
  }
  return "pglite://./.local/pgdata";
}

function createDbState(url: string): DbState {
  if (url.startsWith("pglite://")) {
    const target = url.slice("pglite://".length);
    let pglite: PGlite;
    if (target === "memory" || target === ":memory:" || target === "") {
      pglite = new PGlite();
    } else {
      const resolvedPath = path.resolve(process.cwd(), target);
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
      pglite = new PGlite(resolvedPath);
    }
    const db = drizzlePglite(pglite, { schema });
    return { db, driver: "pglite", url, pglite };
  }

  const pool = new Pool({ connectionString: url });
  const db = drizzlePg(pool, { schema });
  return { db, driver: "pg", url, pool };
}

export function getDbState(): DbState {
  const url = resolveDatabaseUrl();
  if (!globalForDb.__saasUmkmDbState || globalForDb.__saasUmkmDbState.url !== url) {
    globalForDb.__saasUmkmDbState = createDbState(url);
  }
  return globalForDb.__saasUmkmDbState;
}

export function getDb(): AppDb {
  return getDbState().db;
}

export async function execRawSql(sqlText: string): Promise<void> {
  const state = getDbState();
  if (state.driver === "pglite" && state.pglite) {
    await state.pglite.exec(sqlText);
    return;
  }
  if (state.pool) {
    await state.pool.query(sqlText);
    return;
  }
  throw new Error("Database connection is not initialized");
}

export async function queryRawSql<T = Record<string, unknown>>(
  sqlText: string,
  params: unknown[] = []
): Promise<T[]> {
  const state = getDbState();
  if (state.driver === "pglite" && state.pglite) {
    const res = await state.pglite.query<T>(sqlText, params);
    return res.rows;
  }
  if (state.pool) {
    const res = await state.pool.query(sqlText, params);
    return res.rows as T[];
  }
  throw new Error("Database connection is not initialized");
}

export async function closeDb(): Promise<void> {
  const state = globalForDb.__saasUmkmDbState;
  if (!state) return;
  if (state.pool) {
    await state.pool.end();
  }
  if (state.pglite) {
    await state.pglite.close();
  }
  globalForDb.__saasUmkmDbState = undefined;
}
