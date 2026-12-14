"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  CheckCircle2,
  Flame,
  Minus,
  Percent,
  Plus,
  Receipt,
  Search,
  Trash2,
  Utensils,
} from "lucide-react";
import { AppNav } from "@/components/AppNav";
import { useAuth } from "@/components/AuthContext";
import { ManagerPinModal } from "@/components/ManagerPinModal";
import { BillSummary, SettlementModal } from "@/components/SettlementModal";
import { formatINR, round2 } from "@/lib/format";

interface MenuItem {
  id: string;
  name: string;
  category: string;
  price: number;
  taxRate: number;
}

interface CartItem {
  menuItem: MenuItem;
  qty: number;
  notes: string;
}

interface KotRecord {
  id: string;
  kotNumber: number;
  tableNumber: string;
  status: "OPEN" | "PREPARING" | "SERVED" | "BILLED" | "VOID";
  createdAt: string;
  itemsJson: Array<{
    menuItemId: string;
    name: string;
    qty: number;
    price: number;
    taxRate?: number;
    notes?: string;
  }>;
  waiter: { name: string };
}

const TABLES = ["T-01", "T-02", "T-03", "T-04", "T-05", "T-06", "T-07", "T-08", "TAKEAWAY"];

export default function PosPage() {
  const router = useRouter();
  const { user, activeShift, loading: authLoading } = useAuth();

  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [selectedTable, setSelectedTable] = useState("T-01");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [activeKots, setActiveKots] = useState<KotRecord[]>([]);
  const [unpaidBills, setUnpaidBills] = useState<BillSummary[]>([]);
  const [toast, setToast] = useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [firingKot, setFiringKot] = useState(false);
  const [generatingBill, setGeneratingBill] = useState(false);

  // Modals
  const [voidTargetKot, setVoidTargetKot] = useState<KotRecord | null>(null);
  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [discountAmountInput, setDiscountAmountInput] = useState("");
  const [settlementBill, setSettlementBill] = useState<BillSummary | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/");
    }
  }, [authLoading, user, router]);

  const showToast = (type: "ok" | "err", msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4000);
  };

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      const [menuRes, kotsRes, billsRes] = await Promise.all([
        fetch("/api/menu"),
        fetch("/api/kots?active=true"),
        fetch("/api/bills?status=UNPAID,PARTIALLY_PAID"),
      ]);
      if (menuRes.ok) {
        const m = await menuRes.json();
        setMenu(m.items || []);
      }
      if (kotsRes.ok) {
        const k = await kotsRes.json();
        setActiveKots(k.kots || []);
      }
      if (billsRes.ok) {
        const b = await billsRes.json();
        setUnpaidBills(b.bills || []);
      }
    } catch {
      // ignore transient error
    }
  }, [user]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 10000);
    return () => clearInterval(interval);
  }, [loadData]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(menu.map((m) => m.category)));
    return ["ALL", ...cats];
  }, [menu]);

  const filteredMenu = useMemo(() => {
    return menu.filter((item) => {
      const matchCat =
        selectedCategory === "ALL" || item.category === selectedCategory;
      const matchSearch =
        !search.trim() ||
        item.name.toLowerCase().includes(search.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [menu, selectedCategory, search]);

  const tableKots = useMemo(
    () => activeKots.filter((k) => k.tableNumber === selectedTable),
    [activeKots, selectedTable]
  );

  const tableBills = useMemo(
    () => unpaidBills.filter((b) => b.tableNumber === selectedTable),
    [unpaidBills, selectedTable]
  );

  const addToCart = (item: MenuItem) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.menuItem.id === item.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], qty: copy[idx].qty + 1 };
        return copy;
      }
      return [...prev, { menuItem: item, qty: 1, notes: "" }];
    });
  };

  const updateCartQty = (menuItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) =>
          c.menuItem.id === menuItemId ? { ...c, qty: c.qty + delta } : c
        )
        .filter((c) => c.qty > 0)
    );
  };

  const updateCartNote = (menuItemId: string, notes: string) => {
    setCart((prev) =>
      prev.map((c) => (c.menuItem.id === menuItemId ? { ...c, notes } : c))
    );
  };

  const cartSubtotal = round2(
    cart.reduce((sum, c) => sum + c.menuItem.price * c.qty, 0)
  );

  const handleFireKot = async () => {
    if (cart.length === 0) return;
    setFiringKot(true);
    try {
      const res = await fetch("/api/kots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tableNumber: selectedTable,
          items: cart.map((c) => ({
            menuItemId: c.menuItem.id,
            qty: c.qty,
            notes: c.notes || undefined,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("err", data.error || "Failed to fire KOT");
        return;
      }
      setCart([]);
      showToast("ok", `KOT #${data.kot.kotNumber} fired to Kitchen for ${selectedTable}`);
      await loadData();
    } catch {
      showToast("err", "Network error firing KOT");
    } finally {
      setFiringKot(false);
    }
  };

  const handleGenerateBill = async (discountAmount = 0, managerPin?: string, reason?: string) => {
    setGeneratingBill(true);
    try {
      const res = await fetch("/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tableNumber: selectedTable,
          discountAmount,
          managerPin,
          discountReason: reason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate bill");
      }
      showToast("ok", `Generated ${data.bill.billNumber} for ${selectedTable}`);
      await loadData();
      setSettlementBill(data.bill);
    } catch (err) {
      if (managerPin) throw err; // Let ManagerPinModal display the error
      showToast("err", err instanceof Error ? err.message : "Failed to generate bill");
    } finally {
      setGeneratingBill(false);
    }
  };

  const handleVoidKotConfirm = async (pin: string, reason: string) => {
    if (!voidTargetKot) return;
    const res = await fetch(`/api/kots/${voidTargetKot.id}/void`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ managerPin: pin, reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to void KOT");
    }
    showToast("ok", `KOT #${voidTargetKot.kotNumber} voided & logged`);
    await loadData();
  };

  if (authLoading || !user) return null;

  const canBill = user.role !== "WAITER";

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      <AppNav />

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2 ${
            toast.type === "ok"
              ? "bg-emerald-600 text-white"
              : "bg-red-600 text-white"
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          {toast.msg}
        </div>
      )}

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 max-w-[1600px] w-full mx-auto">
        {/* LEFT: Menu Categories & Items */}
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    selectedCategory === cat
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="relative sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search menu..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredMenu.map((item) => (
              <button
                key={item.id}
                onClick={() => addToCart(item)}
                className="bg-white hover:border-emerald-500 active:scale-[0.98] border border-slate-200 rounded-2xl p-3.5 text-left transition-all shadow-2xs flex flex-col justify-between min-h-[112px]"
              >
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
                    {item.category}
                  </span>
                  <h3 className="font-semibold text-slate-900 text-sm mt-2 leading-snug">
                    {item.name}
                  </h3>
                </div>
                <div className="flex items-center justify-between mt-3 pt-2 border-t border-slate-100">
                  <span className="font-bold text-slate-900 text-base">
                    {formatINR(item.price)}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    +{item.taxRate}% GST
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* RIGHT: Table Selector, Draft KOT, Active KOTs & Billing */}
        <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-3">
          {/* Table Selector */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <Utensils className="w-3.5 h-3.5" /> Select Table
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {TABLES.map((t) => {
                const hasActivity =
                  activeKots.some((k) => k.tableNumber === t) ||
                  unpaidBills.some((b) => b.tableNumber === t);
                const selected = selectedTable === t;
                return (
                  <button
                    key={t}
                    onClick={() => setSelectedTable(t)}
                    className={`relative py-2 rounded-xl text-xs font-bold border transition-all ${
                      selected
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : hasActivity
                        ? "bg-amber-50 text-amber-800 border-amber-300"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {t}
                    {hasActivity && !selected && (
                      <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-500" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Draft KOT Cart */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-900 text-sm">
                New KOT • {selectedTable}
              </h2>
              {cart.length > 0 && (
                <button
                  onClick={() => setCart([])}
                  className="text-xs text-red-600 hover:underline flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" /> Clear
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Tap menu items on the left to build a KOT
              </p>
            ) : (
              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {cart.map((c) => (
                  <div
                    key={c.menuItem.id}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-semibold text-slate-800">
                        {c.menuItem.name}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => updateCartQty(c.menuItem.id, -1)}
                          className="w-7 h-7 rounded-lg bg-white border border-slate-300 flex items-center justify-center hover:bg-slate-100"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-6 text-center text-sm font-bold">
                          {c.qty}
                        </span>
                        <button
                          onClick={() => updateCartQty(c.menuItem.id, 1)}
                          className="w-7 h-7 rounded-lg bg-white border border-slate-300 flex items-center justify-center hover:bg-slate-100"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={c.notes}
                        onChange={(e) =>
                          updateCartNote(c.menuItem.id, e.target.value)
                        }
                        placeholder="Kitchen note (e.g. less spicy)..."
                        className="flex-1 px-2 py-1 text-xs rounded-lg border border-slate-200 bg-white"
                      />
                      <span className="text-xs font-bold text-slate-700">
                        {formatINR(c.menuItem.price * c.qty)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <button
              onClick={handleFireKot}
              disabled={cart.length === 0 || firingKot}
              className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <Flame className="w-4 h-4 text-amber-400" />
              {firingKot
                ? "Firing KOT..."
                : `Fire Immutable KOT (${formatINR(cartSubtotal)})`}
            </button>
          </div>

          {/* Active KOTs on Selected Table */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-900 text-sm">
                Active KOTs ({tableKots.length})
              </h2>
              {canBill && tableKots.length > 0 && (
                <button
                  onClick={() => setDiscountModalOpen(true)}
                  className="text-xs font-semibold text-amber-700 hover:underline flex items-center gap-1"
                >
                  <Percent className="w-3 h-3" /> Bill + Discount
                </button>
              )}
            </div>

            {tableKots.length === 0 ? (
              <p className="text-xs text-slate-400 py-2 text-center">
                No unbilled KOTs on {selectedTable}
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {tableKots.map((kot) => (
                  <div
                    key={kot.id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs text-slate-900">
                          KOT #{kot.kotNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            kot.status === "SERVED"
                              ? "bg-emerald-100 text-emerald-700"
                              : kot.status === "PREPARING"
                              ? "bg-amber-100 text-amber-700"
                              : "bg-blue-100 text-blue-700"
                          }`}
                        >
                          {kot.status}
                        </span>
                      </div>
                      <button
                        onClick={() => setVoidTargetKot(kot)}
                        className="text-[11px] font-semibold text-red-600 hover:bg-red-50 px-2 py-1 rounded-lg flex items-center gap-1"
                      >
                        <Ban className="w-3 h-3" /> Void
                      </button>
                    </div>
                    <ul className="text-xs text-slate-600 space-y-0.5">
                      {kot.itemsJson.map((it, idx) => (
                        <li key={idx} className="flex justify-between">
                          <span>
                            {it.qty}× {it.name}
                            {it.notes ? ` (${it.notes})` : ""}
                          </span>
                          <span className="font-medium">
                            {formatINR(it.price * it.qty)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            {canBill && tableKots.length > 0 && (
              <button
                onClick={() => handleGenerateBill(0)}
                disabled={generatingBill}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
              >
                <Receipt className="w-4 h-4" />
                {generatingBill ? "Generating..." : "Generate Consolidated Bill"}
              </button>
            )}
          </div>

          {/* Unpaid Bills on Selected Table */}
          {canBill && tableBills.length > 0 && (
            <div className="bg-white rounded-2xl border-2 border-emerald-500 p-4 space-y-3">
              <h2 className="font-bold text-slate-900 text-sm">
                Pending Settlement • {selectedTable}
              </h2>
              {tableBills.map((b) => (
                <div
                  key={b.id}
                  className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2"
                >
                  <div className="flex items-center justify-between text-sm font-bold text-slate-900">
                    <span>{b.billNumber}</span>
                    <span>Due: {formatINR(b.remainingAmount)}</span>
                  </div>
                  <div className="text-xs text-slate-600 flex justify-between">
                    <span>
                      Sub: {formatINR(b.subtotal)} + Tax: {formatINR(b.taxAmount)}
                      {b.discountAmount > 0
                        ? ` - Disc: ${formatINR(b.discountAmount)}`
                        : ""}
                    </span>
                    <span className="font-semibold">{b.status}</span>
                  </div>
                  <button
                    onClick={() => setSettlementBill(b)}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm"
                  >
                    Settle Bill (QR / Cash / Split)
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Void KOT Manager PIN Modal */}
      <ManagerPinModal
        isOpen={!!voidTargetKot}
        title={`Void KOT #${voidTargetKot?.kotNumber ?? ""}`}
        description="KOTs are immutable. Cancelling requires Manager/Owner PIN authorization and is permanently logged."
        onClose={() => setVoidTargetKot(null)}
        onConfirm={handleVoidKotConfirm}
      />

      {/* Discount + Bill Manager PIN Modal */}
      <ManagerPinModal
        isOpen={discountModalOpen}
        title={`Apply Discount & Bill ${selectedTable}`}
        description="Enter discount amount (₹) and authorize with Manager/Owner PIN."
        reasonPlaceholder="e.g. Regular patron 10% courtesy discount"
        onClose={() => setDiscountModalOpen(false)}
        onConfirm={async (pin, reason) => {
          const disc = Number(discountAmountInput) || 0;
          if (disc <= 0) throw new Error("Enter a discount amount greater than ₹0");
          await handleGenerateBill(disc, pin, reason);
          setDiscountAmountInput("");
        }}
      />
      {discountModalOpen && (
        <div className="fixed bottom-4 left-4 z-[60] bg-white p-3 rounded-xl shadow-xl border border-slate-200 flex items-center gap-2">
          <label className="text-xs font-bold text-slate-700">Discount ₹:</label>
          <input
            type="number"
            min={1}
            value={discountAmountInput}
            onChange={(e) => setDiscountAmountInput(e.target.value)}
            placeholder="e.g. 100"
            className="w-24 px-2 py-1 rounded-lg border border-slate-300 text-sm font-bold"
          />
        </div>
      )}

      {/* Settlement Modal */}
      <SettlementModal
        isOpen={!!settlementBill}
        bill={settlementBill}
        hasOpenShift={!!activeShift}
        onClose={() => setSettlementBill(null)}
        onSettled={() => {
          showToast("ok", "Payment recorded & shift ledger updated!");
          loadData();
        }}
      />
    </div>
  );
}
