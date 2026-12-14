"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Calculator,
  CheckCircle2,
  EyeOff,
  Lock,
  PlusCircle,
  Vault,
} from "lucide-react";
import { AppNav } from "@/components/AppNav";
import { useAuth } from "@/components/AuthContext";
import { formatINR, round2 } from "@/lib/format";

interface CashMovementRow {
  id: string;
  type: "PAY_IN" | "PAY_OUT";
  amount: number;
  reason: string;
  receiptPhotoUrl?: string | null;
  approvedBy?: { name: string } | null;
  createdAt: string;
}

interface ShiftRow {
  id: string;
  cashier: { id: string; name: string; role: string };
  openedAt: string;
  closedAt: string | null;
  openingFloat: number;
  expectedCash: number | null;
  actualCountedCash: number | null;
  variance: number | null;
  status: "OPEN" | "CLOSED";
  summary: {
    qrTotal: number;
    payInsTotal: number;
    payOutsTotal: number;
  };
  cashMovements: CashMovementRow[];
}

interface ZReport {
  id: string;
  openedAt: string;
  closedAt: string;
  openingFloat: number;
  expectedCash: number;
  actualCountedCash: number;
  variance: number;
  exceedsThreshold: boolean;
  threshold: number;
}

const DENOMINATIONS = [
  { key: "2000", label: "₹2,000 Notes", value: 2000 },
  { key: "500", label: "₹500 Notes", value: 500 },
  { key: "200", label: "₹200 Notes", value: 200 },
  { key: "100", label: "₹100 Notes", value: 100 },
  { key: "50", label: "₹50 Notes", value: 50 },
  { key: "20", label: "₹20 Notes", value: 20 },
  { key: "10", label: "₹10 Notes", value: 10 },
] as const;

export default function ShiftPage() {
  const router = useRouter();
  const { user, loading: authLoading, refreshAuth } = useAuth();

  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [openingFloat, setOpeningFloat] = useState("2000");
  const [openingShift, setOpeningShift] = useState(false);

  // Cash movement form
  const [moveType, setMoveType] = useState<"PAY_OUT" | "PAY_IN">("PAY_OUT");
  const [moveAmount, setMoveAmount] = useState("");
  const [moveReason, setMoveReason] = useState("");
  const [moveReceiptUrl, setMoveReceiptUrl] = useState("");
  const [moveManagerPin, setMoveManagerPin] = useState("");
  const [loggingMove, setLoggingMove] = useState(false);

  // Blind close denomination state
  const [counts, setCounts] = useState<Record<string, number>>({
    "2000": 0,
    "500": 0,
    "200": 0,
    "100": 0,
    "50": 0,
    "20": 0,
    "10": 0,
  });
  const [coinsAmount, setCoinsAmount] = useState("0");
  const [closingShift, setClosingShift] = useState(false);
  const [zReport, setZReport] = useState<ZReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/");
    }
  }, [authLoading, user, router]);

  const loadShifts = useCallback(async () => {
    if (!user) return;
    const res = await fetch("/api/shifts", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setShifts(data.shifts || []);
    }
  }, [user]);

  useEffect(() => {
    loadShifts();
  }, [loadShifts]);

  if (authLoading || !user) return null;

  const myOpenShift = shifts.find(
    (s) => s.status === "OPEN" && s.cashier.id === user.userId
  );

  const countedTotal = round2(
    DENOMINATIONS.reduce(
      (sum, d) => sum + (counts[d.key] || 0) * d.value,
      0
    ) + (Number(coinsAmount) || 0)
  );

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOpeningShift(true);
    try {
      const res = await fetch("/api/shifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ openingFloat: Number(openingFloat) || 0 }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to open shift");
        return;
      }
      setZReport(null);
      await refreshAuth();
      await loadShifts();
    } catch {
      setError("Network error opening shift");
    } finally {
      setOpeningShift(false);
    }
  };

  const handleLogMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoggingMove(true);
    try {
      const res = await fetch("/api/cash-movements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: moveType,
          amount: Number(moveAmount),
          reason: moveReason,
          receiptPhotoUrl: moveReceiptUrl || undefined,
          managerPin: moveManagerPin || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to log cash movement");
        return;
      }
      setMoveAmount("");
      setMoveReason("");
      setMoveReceiptUrl("");
      setMoveManagerPin("");
      await loadShifts();
    } catch {
      setError("Network error logging cash movement");
    } finally {
      setLoggingMove(false);
    }
  };

  const handleBlindClose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myOpenShift) return;
    setError(null);
    setClosingShift(true);
    try {
      const res = await fetch(`/api/shifts/${myOpenShift.id}/close`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          denominations: {
            "2000": counts["2000"] || 0,
            "500": counts["500"] || 0,
            "200": counts["200"] || 0,
            "100": counts["100"] || 0,
            "50": counts["50"] || 0,
            "20": counts["20"] || 0,
            "10": counts["10"] || 0,
            coins: Number(coinsAmount) || 0,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to close shift");
        return;
      }
      setZReport(data.zReport);
      await refreshAuth();
      await loadShifts();
    } catch {
      setError("Network error closing shift");
    } finally {
      setClosingShift(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      <AppNav />

      <main className="flex-1 p-5 max-w-6xl w-full mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
              <Vault className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                Cash Shift & Blind Drawer Reconciliation
              </h1>
              <p className="text-xs text-slate-500">
                Expected drawer cash is strictly hidden until Z-Report submission
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Z-Report Result Banner after Blind Close */}
        {zReport && (
          <div
            className={`rounded-2xl border-2 p-5 space-y-4 ${
              zReport.exceedsThreshold
                ? "bg-red-50 border-red-400"
                : "bg-emerald-50 border-emerald-400"
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {zReport.exceedsThreshold ? (
                  <AlertTriangle className="w-6 h-6 text-red-600" />
                ) : (
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                )}
                <div>
                  <h2 className="font-bold text-lg text-slate-900">
                    Blind Shift Closed — Z-Report Generated
                  </h2>
                  <p className="text-xs text-slate-600">
                    Shift locked at {new Date(zReport.closedAt).toLocaleString("en-IN")}
                  </p>
                </div>
              </div>
              {zReport.exceedsThreshold && (
                <span className="px-3 py-1 rounded-full bg-red-600 text-white text-xs font-bold">
                  FLAGGED ON OWNER DASHBOARD (±₹{zReport.threshold})
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                <div className="text-xs text-slate-500">System Expected Cash</div>
                <div className="text-xl font-bold text-slate-900">
                  {formatINR(zReport.expectedCash)}
                </div>
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                <div className="text-xs text-slate-500">Actual Counted Cash</div>
                <div className="text-xl font-bold text-slate-900">
                  {formatINR(zReport.actualCountedCash)}
                </div>
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                <div className="text-xs text-slate-500">Cash Variance</div>
                <div
                  className={`text-xl font-bold ${
                    zReport.variance === 0
                      ? "text-emerald-600"
                      : zReport.variance < 0
                      ? "text-red-600"
                      : "text-amber-600"
                  }`}
                >
                  {zReport.variance > 0 ? "+" : ""}
                  {formatINR(zReport.variance)}
                </div>
              </div>
            </div>
          </div>
        )}

        {!myOpenShift ? (
          /* OPEN SHIFT FORM */
          <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-lg space-y-4 shadow-xs">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <PlusCircle className="w-5 h-5 text-emerald-600" />
              Open New Cash Shift
            </h2>
            <p className="text-sm text-slate-600">
              Declare your opening cash drawer float before accepting any cash
              payments on the POS.
            </p>
            <form onSubmit={handleOpenShift} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Opening Cash Float (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={openingFloat}
                  onChange={(e) => setOpeningFloat(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 text-lg font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={openingShift}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm"
              >
                {openingShift ? "Opening Shift..." : "Declare Float & Open Shift"}
              </button>
            </form>
          </div>
        ) : (
          /* ACTIVE SHIFT WORKSPACE */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Mid-Shift Cash Movements */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 text-xs font-bold">
                    ACTIVE SHIFT OPEN
                  </span>
                  <span className="text-xs text-slate-500">
                    Opened {new Date(myOpenShift.openedAt).toLocaleTimeString("en-IN")}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-xs text-slate-500">Opening Float</div>
                    <div className="text-base font-bold text-slate-900">
                      {formatINR(myOpenShift.openingFloat)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-900 text-white">
                    <div className="text-xs text-slate-400 flex items-center gap-1">
                      <EyeOff className="w-3 h-3" /> Expected Cash
                    </div>
                    <div className="text-base font-bold text-amber-400">
                      BLIND (Hidden)
                    </div>
                  </div>
                </div>
              </div>

              {/* Log Petty Cash PAY_IN / PAY_OUT */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <h2 className="font-bold text-slate-900 text-sm">
                  Mid-Shift Cash Movement (Petty Cash)
                </h2>
                <form onSubmit={handleLogMovement} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMoveType("PAY_OUT")}
                      className={`py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 ${
                        moveType === "PAY_OUT"
                          ? "bg-red-50 border-red-400 text-red-700"
                          : "bg-slate-50 border-slate-200 text-slate-600"
                      }`}
                    >
                      <ArrowUpCircle className="w-4 h-4" /> Cash Pay-Out
                    </button>
                    <button
                      type="button"
                      onClick={() => setMoveType("PAY_IN")}
                      className={`py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 ${
                        moveType === "PAY_IN"
                          ? "bg-emerald-50 border-emerald-400 text-emerald-700"
                          : "bg-slate-50 border-slate-200 text-slate-600"
                      }`}
                    >
                      <ArrowDownCircle className="w-4 h-4" /> Cash Pay-In
                    </button>
                  </div>

                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    value={moveAmount}
                    onChange={(e) => setMoveAmount(e.target.value)}
                    placeholder="Amount (₹)"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
                  />
                  <input
                    type="text"
                    value={moveReason}
                    onChange={(e) => setMoveReason(e.target.value)}
                    placeholder="Mandatory reason (e.g. Milk & ice purchase)"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={moveReceiptUrl}
                      onChange={(e) => setMoveReceiptUrl(e.target.value)}
                      placeholder="Receipt URL (optional)"
                      className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                    />
                    <input
                      type="password"
                      maxLength={4}
                      value={moveManagerPin}
                      onChange={(e) =>
                        setMoveManagerPin(e.target.value.replace(/\D/g, "").slice(0, 4))
                      }
                      placeholder="Manager PIN (optional)"
                      className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loggingMove}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs"
                  >
                    {loggingMove ? "Recording..." : "Record Cash Movement"}
                  </button>
                </form>

                {myOpenShift.cashMovements.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="text-xs font-bold text-slate-500">
                      This Shift Movements
                    </div>
                    {myOpenShift.cashMovements.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50"
                      >
                        <div>
                          <span
                            className={`font-bold mr-1.5 ${
                              m.type === "PAY_OUT"
                                ? "text-red-600"
                                : "text-emerald-600"
                            }`}
                          >
                            {m.type === "PAY_OUT" ? "-" : "+"}
                            {formatINR(m.amount)}
                          </span>
                          <span className="text-slate-700">{m.reason}</span>
                        </div>
                        <span className="text-[10px] text-slate-400">
                          {m.approvedBy ? `Approved: ${m.approvedBy.name}` : "Unapproved"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Blind Shift Closing Denomination Calculator */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calculator className="w-5 h-5 text-emerald-600" />
                  <h2 className="font-bold text-slate-900 text-base">
                    Blind Shift Closing (Z-Report)
                  </h2>
                </div>
                <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200 flex items-center gap-1">
                  <EyeOff className="w-3.5 h-3.5" /> Blind Mode Active
                </span>
              </div>

              <p className="text-xs text-slate-500">
                Count every physical note and coin in your cash drawer. System
                expected cash is revealed only after you lock the shift.
              </p>

              <form onSubmit={handleBlindClose} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {DENOMINATIONS.map((d) => {
                    const count = counts[d.key] || 0;
                    return (
                      <div
                        key={d.key}
                        className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50"
                      >
                        <div>
                          <div className="text-sm font-bold text-slate-800">
                            {d.label}
                          </div>
                          <div className="text-xs text-slate-500">
                            = {formatINR(count * d.value)}
                          </div>
                        </div>
                        <input
                          type="number"
                          min={0}
                          value={count}
                          onChange={(e) =>
                            setCounts((prev) => ({
                              ...prev,
                              [d.key]: Math.max(0, parseInt(e.target.value, 10) || 0),
                            }))
                          }
                          className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-bold text-sm"
                        />
                      </div>
                    );
                  })}

                  <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50">
                    <div>
                      <div className="text-sm font-bold text-slate-800">
                        Coins Total (₹)
                      </div>
                      <div className="text-xs text-slate-500">
                        Loose coins value
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={coinsAmount}
                      onChange={(e) => setCoinsAmount(e.target.value)}
                      className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-bold text-sm"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-300">
                    Total Physical Cash Counted
                  </span>
                  <span className="text-2xl font-bold text-emerald-400">
                    {formatINR(countedTotal)}
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={closingShift}
                  className="w-full py-3.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
                >
                  <Lock className="w-4 h-4" />
                  {closingShift
                    ? "Locking Shift & Generating Z-Report..."
                    : "Lock Shift & Submit Blind Count"}
                </button>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
