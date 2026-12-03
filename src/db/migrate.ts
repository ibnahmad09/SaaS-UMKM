import "dotenv/config";
import fs from "fs";
import path from "path";
import { execRawSql, queryRawSql, closeDb } from "./index";

export async function runMigrations(): Promise<string[]> {
  const migrationsDir = path.resolve(process.cwd(), "drizzle");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  await execRawSql(`
    CREATE TABLE IF NOT EXISTS _schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  const appliedRows = await queryRawSql<{ filename: string }>(
    `SELECT filename FROM _schema_migrations`
  );
  const applied = new Set(appliedRows.map((r) => r.filename));
  const newlyApplied: string[] = [];

  for (const filename of files) {
    if (applied.has(filename)) continue;
    const sqlText = fs.readFileSync(path.join(migrationsDir, filename), "utf8");
    await execRawSql(sqlText);
    await queryRawSql(
      `INSERT INTO _schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
      [filename]
    );
    newlyApplied.push(filename);
  }

  return newlyApplied;
}

if (require.main === module) {
  runMigrations()
    .then((applied) => {
      if (applied.length === 0) {
        console.log("Semua migrasi sudah diterapkan.");
      } else {
        console.log("Migrasi berhasil diterapkan:", applied.join(", "));
      }
    })
    .catch((err) => {
      console.error("Gagal menjalankan migrasi:", err);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}
