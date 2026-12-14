"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertOctagon,
  Banknote,
  Download,
  IndianRupee,
  QrCode,
  ShieldAlert,
  TrendingUp,
  Vault,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppNav } from "@/components/AppNav";
import { useAuth } from "@/components/AuthContext";
import { formatINR } from "@/lib/format";

interface AnalyticsData {
  kpis: {
    todayQrCollected: number;
    todayCashCollected: number;
    todayTotalSales: number;
    expectedCashInActiveDrawers: number;
    verifiedClosedCashToday: number;
    activeShiftsCount: number;
    varianceThreshold: number;
  };
  dailySeries: Array<{ date: string; qr: number; cash: number; total: number }>;
  shifts: Array<{
    id: string;
    cashierName: string;
    openedAt: string;
    closedAt: string | null;
    openingFloat: number;
    expectedCash: number;
    actualCountedCash: number | null;
    variance: number | null;
    denominationsJson: Record<string, number> | null;
    status: "OPEN" | "CLOSED";
    qrSales: number;
    cashSales: number;
    payOuts: number;
  }>;
  auditLogs: Array<{
    id: string;
    action: "VOID_KOT" | "APPLY_DISCOUNT" | "CASH_PAYOUT" | "SHIFT_VARIANCE";
    entityId: string;
    actor: { name: string; role: string };
    approver: { name: string; role: string } | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
}

export default function DashboardPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [expandedShiftId, setExpandedShiftId] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading) {
      if (!user) {
        router.replace("/");
      } else if (user.role !== "OWNER" && user.role !== "MANAGER") {
        router.replace("/pos");
      }
    }
  }, [authLoading, user, router]);

  const loadAnalytics = useCallback(async () => {
    if (!user || (user.role !== "OWNER" && user.role !== "MANAGER")) return;
    const params = new URLSearchParams();
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    if (statusFilter !== "ALL") params.set("status", statusFilter);

    const res = await fetch(`/api/analytics?${params.toString()}`, {
      cache: "no-store",
    });
    if (res.ok) {
      setData(await res.json());
    }
  }, [user, fromDate, toDate, statusFilter]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      "Shift ID",
      "Cashier",
      "Status",
      "Opened At",
      "Closed At",
      "Opening Float",
      "QR Sales",
      "Cash Sales",
      "Pay Outs",
      "Expected Cash",
      "Counted Cash",
      "Variance",
      "Denominations",
    ];
    const rows = data.shifts.map((s) => [
      s.id,
      s.cashierName,
      s.status,
      new Date(s.openedAt).toISOString(),
      s.closedAt ? new Date(s.closedAt).toISOString() : "",
      s.openingFloat,
      s.qrSales,
      s.cashSales,
      s.payOuts,
      s.expectedCash,
      s.actualCountedCash ?? "",
      s.variance ?? "",
      s.denominationsJson ? JSON.stringify(s.denominationsJson).replace(/"/g, "'") : "",
    ]);

    const csvContent =
      [headers, ...rows].map((r) => r.map((v) => `"${v}"`).join(",")).join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shift-reconciliation-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (authLoading || !user || !data) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col">
        <AppNav />
        <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
          Loading Owner Analytics...
        </div>
      </div>
    );
  }

  const pieData = [
    { name: "UPI / QR", value: data.kpis.todayQrCollected || 0 },
    { name: "Cash", value: data.kpis.todayCashCollected || 0 },
  ];

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      <AppNav />

      <main className="flex-1 p-5 max-w-[1600px] w-full mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Owner Analytics & Anti-Leakage Control
            </h1>
            <p className="text-xs text-slate-500">
              Real-time cash vs. QR breakdown, blind shift variances, and audit trail
            </p>
          </div>
          <button
            onClick={handleExportCsv}
            className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            Export Reconciliation CSV
          </button>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Today&apos;s QR Collected</span>
              <QrCode className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900">
              {formatINR(data.kpis.todayQrCollected)}
            </div>
            <div className="text-[11px] text-blue-600 font-medium">
              Bank / Gateway verifiable
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Expected Cash in Active Drawers</span>
              <Vault className="w-4 h-4 text-amber-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900">
              {formatINR(data.kpis.expectedCashInActiveDrawers)}
            </div>
            <div className="text-[11px] text-amber-600 font-medium">
              Across {data.kpis.activeShiftsCount} open shift(s)
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Verified Closed Cash (Today)</span>
              <Banknote className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900">
              {formatINR(data.kpis.verifiedClosedCashToday)}
            </div>
            <div className="text-[11px] text-emerald-600 font-medium">
              Counted & locked via Z-Report
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Today&apos;s Total Sales</span>
              <TrendingUp className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900">
              {formatINR(data.kpis.todayTotalSales)}
            </div>
            <div className="text-[11px] text-slate-500 font-medium">
              Cash: {formatINR(data.kpis.todayCashCollected)} + QR:{" "}
              {formatINR(data.kpis.todayQrCollected)}
            </div>
          </div>
        </div>

        {/* Charts & Anti-Leakage Audit Feed */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* 7-Day Bar Chart */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-slate-900 text-sm">
              7-Day QR vs. Cash Collections (₹)
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.dailySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="qr" name="QR / UPI" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="cash" name="Cash" fill="#059669" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Today's Payment Split Pie Chart */}
          <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-slate-900 text-sm">
              Today&apos;s Payment Mode Split
            </h2>
            <div className="h-64">
              {data.kpis.todayTotalSales === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  No settlements recorded today yet
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={75}
                      paddingAngle={4}
                    >
                      <Cell fill="#2563eb" />
                      <Cell fill="#059669" />
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Variance & Anti-Leakage Audit Feed */}
          <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <AlertOctagon className="w-4 h-4 text-red-600" />
                Anti-Leakage & Audit Feed
              </h2>
              <span className="text-[11px] text-slate-400">
                Threshold: ±₹{data.kpis.varianceThreshold}
              </span>
            </div>

            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {data.auditLogs.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No audit alerts logged
                </p>
              ) : (
                data.auditLogs.map((log) => {
                  const isVariance = log.action === "SHIFT_VARIANCE";
                  const isUnapprovedPayout =
                    log.action === "CASH_PAYOUT" &&
                    Boolean(log.metadata?.unapproved);
                  const isHighRisk = isVariance || isUnapprovedPayout;

                  return (
                    <div
                      key={log.id}
                      className={`p-3 rounded-xl border text-xs space-y-1 ${
                        isHighRisk
                          ? "bg-red-50 border-red-300 text-red-900"
                          : "bg-amber-50/70 border-amber-200 text-slate-800"
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="flex items-center gap-1.5">
                          <ShieldAlert
                            className={`w-3.5 h-3.5 ${
                              isHighRisk ? "text-red-600" : "text-amber-600"
                            }`}
                          />
                          {log.action.replace("_", " ")}
                        </span>
                        <span className="text-[10px] font-normal text-slate-500">
                          {new Date(log.createdAt).toLocaleString("en-IN")}
                        </span>
                      </div>

                      <div className="text-[11px]">
                        Actor: <strong>{log.actor.name}</strong>
                        {log.approver && (
                          <>
                            {" "}
                            • Approved by: <strong>{log.approver.name}</strong>
                          </>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-600">
                        {log.action === "SHIFT_VARIANCE" && (
                          <span>
                            Expected {formatINR(log.metadata.expectedCash)} vs
                            Counted {formatINR(log.metadata.actualCountedCash)} →{" "}
                            <strong className="text-red-700">
                              Variance: {formatINR(log.metadata.variance)}
                            </strong>
                          </span>
                        )}
                        {log.action === "VOID_KOT" && (
                          <span>
                            KOT #{String(log.metadata.kotNumber)} (
                            {String(log.metadata.tableNumber)}) —{" "}
                            {String(log.metadata.reason)}
                          </span>
                        )}
                        {log.action === "APPLY_DISCOUNT" && (
                          <span>
                            {String(log.metadata.billNumber)} — Discount{" "}
                            {formatINR(log.metadata.discountAmount)} (
                            {String(log.metadata.reason)})
                          </span>
                        )}
                        {log.action === "CASH_PAYOUT" && (
                          <span>
                            Pay-Out {formatINR(log.metadata.amount)} —{" "}
                            {String(log.metadata.reason)}
                            {Boolean(log.metadata.unapproved) && (
                              <strong className="text-red-700 ml-1">
                                [UNAPPROVED]
                              </strong>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Filterable Shift Reconciliation Table */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-slate-900 text-base flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-emerald-600" />
              Shift Cash Reconciliation History
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs"
              />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold"
              >
                <option value="ALL">All Shifts</option>
                <option value="OPEN">Open Only</option>
                <option value="CLOSED">Closed Only</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-3">Cashier</th>
                  <th className="py-3 px-3">Opened</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Float</th>
                  <th className="py-3 px-3 text-right">QR Sales</th>
                  <th className="py-3 px-3 text-right">Cash Sales</th>
                  <th className="py-3 px-3 text-right">Pay-Outs</th>
                  <th className="py-3 px-3 text-right">Expected Cash</th>
                  <th className="py-3 px-3 text-right">Counted Cash</th>
                  <th className="py-3 px-3 text-right">Variance</th>
                  <th className="py-3 px-3 text-right">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.shifts.map((s) => {
                  const hasAlert =
                    s.variance !== null &&
                    Math.abs(s.variance) > data.kpis.varianceThreshold;
                  const expanded = expandedShiftId === s.id;
                  return (
                    <React.Fragment key={s.id}>
                      <tr className={hasAlert ? "bg-red-50/70" : "hover:bg-slate-50"}>
                        <td className="py-3 px-3 font-semibold text-slate-900">
                          {s.cashierName}
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          {new Date(s.openedAt).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              s.status === "OPEN"
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-slate-200 text-slate-700"
                            }`}
                          >
                            {s.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right">
                          {formatINR(s.openingFloat)}
                        </td>
                        <td className="py-3 px-3 text-right text-blue-700 font-medium">
                          {formatINR(s.qrSales)}
                        </td>
                        <td className="py-3 px-3 text-right text-emerald-700 font-medium">
                          {formatINR(s.cashSales)}
                        </td>
                        <td className="py-3 px-3 text-right text-red-600">
                          {formatINR(s.payOuts)}
                        </td>
                        <td className="py-3 px-3 text-right font-bold">
                          {formatINR(s.expectedCash)}
                        </td>
                        <td className="py-3 px-3 text-right font-bold">
                          {s.actualCountedCash !== null
                            ? formatINR(s.actualCountedCash)
                            : "—"}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-bold ${
                            s.variance === null
                              ? "text-slate-400"
                              : s.variance === 0
                              ? "text-emerald-600"
                              : "text-red-600"
                          }`}
                        >
                          {s.variance !== null
                            ? `${s.variance > 0 ? "+" : ""}${formatINR(s.variance)}`
                            : "—"}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {s.denominationsJson ? (
                            <button
                              onClick={() =>
                                setExpandedShiftId(expanded ? null : s.id)
                              }
                              className="text-emerald-700 font-semibold hover:underline"
                            >
                              {expanded ? "Hide" : "View"}
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                      {expanded && s.denominationsJson && (
                        <tr className="bg-slate-50">
                          <td colSpan={11} className="p-3">
                            <div className="flex flex-wrap gap-2 text-[11px]">
                              <span className="font-bold text-slate-700">
                                Denomination Breakdown:
                              </span>
                              {Object.entries(s.denominationsJson).map(
                                ([denom, count]) => (
                                  <span
                                    key={denom}
                                    className="px-2 py-0.5 rounded bg-white border border-slate-200"
                                  >
                                    {denom === "coins" ? "Coins" : `₹${denom}`}:{" "}
                                    <strong>{count}</strong>
                                  </span>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}
