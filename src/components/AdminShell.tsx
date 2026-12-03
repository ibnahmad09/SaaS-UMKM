"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut, Plus, Shield } from "lucide-react";
import type { PlatformRoleName } from "@/db/schema";

interface AdminShellProps {
  adminName: string;
  adminEmail: string;
  platformRole: PlatformRoleName;
  children: React.ReactNode;
}

export function AdminShell({ adminName, adminEmail, platformRole, children }: AdminShellProps) {
  const router = useRouter();

  async function handleLogout() {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-teal-600 flex items-center justify-center">
              <Shield className="w-4 h-4 text-white" />
            </div>
            <div>
              <Link href="/admin" className="font-bold text-sm tracking-tight hover:underline">
                Admin Platform v0 · Mall Digital UMKM
              </Link>
              <p className="text-[11px] text-slate-300">
                {adminName} ({adminEmail}) ·{" "}
                <span className="uppercase font-semibold text-teal-300">{platformRole}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {platformRole === "superadmin" && (
              <Link
                href="/admin/tenants/new"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-500"
              >
                <Plus className="w-3.5 h-3.5" />
                Onboarding Tenant
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 w-full flex-1">{children}</main>
    </div>
  );
}
