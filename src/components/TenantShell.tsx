"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  ClipboardList,
  Contact,
  CreditCard,
  Home,
  ListChecks,
  LogOut,
  PlusCircle,
  Tag,
  Users,
} from "lucide-react";
import type { TenantRoleName } from "@/db/schema";
import { clearOfflineStorage } from "@/lib/offline-store";

interface TenantShellProps {
  businessName: string;
  userName: string;
  role: TenantRoleName;
  children: React.ReactNode;
}

const ROLE_LABELS: Record<TenantRoleName, string> = {
  owner: "Pemilik (Owner)",
  kasir: "Kasir",
  staf_produksi: "Staf Produksi",
};

export function TenantShell({ businessName, userName, role, children }: TenantShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    await clearOfflineStorage();
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  // US-2: Menu laporan, pembayaran, pelanggan, dan pengaturan harga TIDAK tampil untuk staf_produksi
  const navItems: Array<{ href: string; label: string; icon: React.ReactNode }> = [
    { href: "/dashboard", label: "Beranda", icon: <Home className="w-4 h-4" /> },
  ];

  if (role === "owner") {
    navItems.push(
      { href: "/order", label: "Order & Status", icon: <ClipboardList className="w-4 h-4" /> },
      { href: "/order/baru", label: "Order Baru", icon: <PlusCircle className="w-4 h-4" /> },
      { href: "/pelanggan", label: "Pelanggan", icon: <Contact className="w-4 h-4" /> },
      { href: "/laporan", label: "Laporan Harian", icon: <BarChart3 className="w-4 h-4" /> },
      { href: "/layanan", label: "Layanan & Harga", icon: <Tag className="w-4 h-4" /> },
      { href: "/staf", label: "Akun Staf", icon: <Users className="w-4 h-4" /> },
      { href: "/langganan", label: "Langganan", icon: <CreditCard className="w-4 h-4" /> },
      { href: "/onboarding", label: "Onboarding", icon: <ListChecks className="w-4 h-4" /> }
    );
  } else if (role === "kasir") {
    navItems.push(
      { href: "/order", label: "Order & Status", icon: <ClipboardList className="w-4 h-4" /> },
      { href: "/order/baru", label: "Order Baru", icon: <PlusCircle className="w-4 h-4" /> },
      { href: "/pelanggan", label: "Pelanggan", icon: <Contact className="w-4 h-4" /> },
      { href: "/layanan", label: "Daftar Layanan", icon: <Tag className="w-4 h-4" /> }
    );
  } else {
    // Staf Produksi: hanya Beranda & Papan Produksi
    navItems.push({
      href: "/order",
      label: "Papan Produksi",
      icon: <ClipboardList className="w-4 h-4" />,
    });
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-bold text-slate-900 truncate">{businessName}</p>
            <p className="text-xs text-slate-500 truncate">
              {userName} · <span className="font-medium text-teal-700">{ROLE_LABELS[role]}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>

        <nav
          aria-label="Navigasi outlet"
          className="max-w-5xl mx-auto px-4 pb-2 flex items-center gap-1 overflow-x-auto"
        >
          {navItems.map((item) => {
            const active =
              pathname === item.href ||
              (item.href === "/order" && pathname.startsWith("/order/") && pathname !== "/order/baru");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                  active
                    ? "bg-teal-700 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {item.icon}
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 w-full flex-1">{children}</main>
    </div>
  );
}
