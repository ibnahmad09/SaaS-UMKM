import "dotenv/config";
import { execRawSql, closeDb } from "./index";
import { runMigrations } from "./migrate";

export async function resetDatabase(): Promise<void> {
  await execRawSql(`
    DROP TABLE IF EXISTS
      admin_audit_logs,
      plan_changes,
      usage_counters,
      tenant_modules,
      notification_logs,
      invoices,
      subscriptions,
      expenses,
      payments,
      order_status_history,
      order_items,
      orders,
      order_sequences,
      services,
      customers,
      auth_sessions,
      platform_admins,
      users,
      tenants,
      roles,
      _schema_migrations
    CASCADE;
  `);
  await runMigrations();
}

if (require.main === module) {
  resetDatabase()
    .then(() => {
      console.log("Basis data berhasil di-reset dan dimigrasi ulang dari nol.");
    })
    .catch((err) => {
      console.error("Gagal reset basis data:", err);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}
