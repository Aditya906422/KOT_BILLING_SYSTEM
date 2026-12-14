"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChefHat,
  CreditCard,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  UtensilsCrossed,
  Vault,
} from "lucide-react";
import { useAuth } from "./AuthContext";

export function AppNav({ dark = false }: { dark?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, activeShift, logout } = useAuth();

  if (!user) return null;

  const isOwnerOrManager = user.role === "OWNER" || user.role === "MANAGER";

  const navItems = [
    { href: "/pos", label: "POS & Billing", icon: UtensilsCrossed, show: true },
    { href: "/kds", label: "Kitchen Display", icon: ChefHat, show: true },
    {
      href: "/shift",
      label: "Shift & Drawer",
      icon: Vault,
      show: user.role !== "WAITER",
    },
    {
      href: "/dashboard",
      label: "Owner Analytics",
      icon: LayoutDashboard,
      show: isOwnerOrManager,
    },
  ].filter((i) => i.show);

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  return (
    <header
      className={`border-b px-4 py-2.5 flex items-center justify-between gap-4 sticky top-0 z-30 ${
        dark
          ? "bg-slate-900 border-slate-800 text-slate-100"
          : "bg-white border-slate-200 text-slate-900"
      }`}
    >
      <div className="flex items-center gap-6">
        <Link href="/pos" className="flex items-center gap-2.5 font-bold text-lg">
          <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
            <CreditCard className="w-4 h-4" />
          </div>
          <span className="hidden sm:inline tracking-tight">Spice Route POS</span>
        </Link>

        <nav className="flex items-center gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? "bg-emerald-600 text-white"
                    : dark
                    ? "text-slate-300 hover:bg-slate-800"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="hidden md:inline">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex items-center gap-3">
        {user.role !== "WAITER" && (
          <Link
            href="/shift"
            className={`px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 border ${
              activeShift
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-amber-50 text-amber-700 border-amber-200"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                activeShift ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
              }`}
            />
            {activeShift ? "Shift Open" : "No Open Shift"}
          </Link>
        )}

        <div
          className={`hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium ${
            dark ? "bg-slate-800 text-slate-200" : "bg-slate-100 text-slate-700"
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          <span>{user.name}</span>
          <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold">
            {user.role}
          </span>
        </div>

        <button
          onClick={handleLogout}
          className={`p-2 rounded-lg transition-colors ${
            dark
              ? "text-slate-400 hover:text-white hover:bg-slate-800"
              : "text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          }`}
          title="Sign Out"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
