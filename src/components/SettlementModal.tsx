"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  QrCode,
  Split,
  X,
} from "lucide-react";
import { formatINR, round2 } from "@/lib/format";

export interface BillSummary {
  id: string;
  billNumber: string;
  tableNumber: string;
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: string;
}

interface SettlementModalProps {
  isOpen: boolean;
  bill: BillSummary | null;
  hasOpenShift: boolean;
  onClose: () => void;
  onSettled: () => void;
}

type PaymentTab = "QR" | "CASH" | "SPLIT";

export function SettlementModal({
  isOpen,
  bill,
  hasOpenShift,
  onClose,
  onSettled,
}: SettlementModalProps) {
  const [tab, setTab] = useState<PaymentTab>("QR");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [gatewayRef, setGatewayRef] = useState("");
  const [cashTendered, setCashTendered] = useState<string>("");
  const [splitQrAmount, setSplitQrAmount] = useState<string>("");
  const [splitCashAmount, setSplitCashAmount] = useState<string>("");
  const [splitCashTendered, setSplitCashTendered] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const remaining = bill ? round2(bill.remainingAmount) : 0;

  useEffect(() => {
    if (!isOpen || !bill) return;
    setError(null);
    setGatewayRef(`UPI-${Date.now().toString().slice(-8)}`);
    setCashTendered(String(remaining));
    const halfQr = round2(remaining / 2);
    const halfCash = round2(remaining - halfQr);
    setSplitQrAmount(String(halfQr));
    setSplitCashAmount(String(halfCash));
    setSplitCashTendered(String(halfCash));
  }, [isOpen, bill, remaining]);

  const qrAmountForCode =
    tab === "SPLIT" ? Number(splitQrAmount) || 0 : remaining;

  useEffect(() => {
    if (!isOpen || !bill || qrAmountForCode <= 0) {
      setQrDataUrl("");
      return;
    }
    const upiUri = `upi://pay?pa=spiceroute@okaxis&pn=Spice%20Route%20Kitchen&am=${qrAmountForCode.toFixed(
      2
    )}&cu=INR&tn=${encodeURIComponent(bill.billNumber)}`;

    QRCode.toDataURL(upiUri, { width: 200, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(""));
  }, [isOpen, bill, qrAmountForCode]);

  if (!isOpen || !bill) return null;

  const cashTenderedNum = Number(cashTendered) || 0;
  const cashChange = round2(Math.max(0, cashTenderedNum - remaining));

  const splitQrNum = round2(Number(splitQrAmount) || 0);
  const splitCashNum = round2(Number(splitCashAmount) || 0);
  const splitCashTenderedNum = round2(Number(splitCashTendered) || 0);
  const splitCashChange = round2(
    Math.max(0, splitCashTenderedNum - splitCashNum)
  );

  const handleSettle = async () => {
    setError(null);
    const legs: Array<{
      mode: "QR" | "CASH";
      amount: number;
      gatewayRef?: string;
      cashTendered?: number;
    }> = [];

    if (tab === "QR") {
      if (!gatewayRef.trim()) {
        setError("Enter or confirm the UPI Gateway Reference ID");
        return;
      }
      legs.push({
        mode: "QR",
        amount: remaining,
        gatewayRef: gatewayRef.trim(),
      });
    } else if (tab === "CASH") {
      if (!hasOpenShift) {
        setError("Open a cash shift before accepting cash payments");
        return;
      }
      if (cashTenderedNum < remaining) {
        setError("Cash tendered cannot be less than the amount due");
        return;
      }
      legs.push({
        mode: "CASH",
        amount: remaining,
        cashTendered: cashTenderedNum,
      });
    } else {
      if (splitQrNum <= 0 || splitCashNum <= 0) {
        setError("Both QR and Cash amounts must be greater than ₹0 for split payment");
        return;
      }
      if (round2(splitQrNum + splitCashNum) > remaining + 0.01) {
        setError("Split total exceeds remaining bill balance");
        return;
      }
      if (!hasOpenShift) {
        setError("Open a cash shift before accepting cash payments");
        return;
      }
      if (splitCashTenderedNum < splitCashNum) {
        setError("Cash tendered cannot be less than the cash split amount");
        return;
      }
      legs.push({
        mode: "QR",
        amount: splitQrNum,
        gatewayRef: gatewayRef.trim() || `UPI-${Date.now().toString().slice(-8)}`,
      });
      legs.push({
        mode: "CASH",
        amount: splitCashNum,
        cashTendered: splitCashTenderedNum,
      });
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ billId: bill.id, payments: legs }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Payment failed");
        return;
      }
      onSettled();
      onClose();
    } catch {
      setError("Network error processing payment");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div>
            <div className="text-xs text-emerald-400 font-semibold uppercase tracking-wider">
              {bill.billNumber} • Table {bill.tableNumber}
            </div>
            <h3 className="text-lg font-bold">
              Amount Due: {formatINR(remaining)}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 p-1.5 gap-1.5">
          {[
            { id: "QR" as const, label: "Online / UPI QR", icon: QrCode },
            { id: "CASH" as const, label: "Cash", icon: Banknote },
            { id: "SPLIT" as const, label: "Split (QR+Cash)", icon: Split },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                }}
                className={`py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                  active
                    ? "bg-white text-emerald-700 shadow-xs border border-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="p-5 space-y-4">
          {!hasOpenShift && (tab === "CASH" || tab === "SPLIT") && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Mandatory Shift Open Required for Cash
                </p>
                <p>
                  You cannot accept cash without an active OPEN shift and declared
                  opening float.{" "}
                  <Link href="/shift" className="underline font-bold">
                    Open Shift Now →
                  </Link>
                </p>
              </div>
            </div>
          )}

          {tab === "QR" && (
            <div className="space-y-4 text-center">
              <div className="inline-block p-3 bg-white border-2 border-slate-200 rounded-2xl shadow-xs">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="UPI Payment QR"
                    className="w-44 h-44 mx-auto"
                  />
                ) : (
                  <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-400">
                    Generating QR...
                  </div>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Scan with GPay / PhonePe / Paytm for{" "}
                <span className="font-bold text-slate-800">
                  {formatINR(remaining)}
                </span>
              </p>
              <div className="text-left">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  UPI / Gateway Transaction Reference
                </label>
                <input
                  type="text"
                  value={gatewayRef}
                  onChange={(e) => setGatewayRef(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>
          )}

          {tab === "CASH" && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Cash Tendered (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 text-xl font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <div className="flex flex-wrap gap-2 mt-2">
                  {[remaining, 500, 1000, 2000].map((preset, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setCashTendered(String(preset))}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                    >
                      {i === 0 ? `Exact (${formatINR(preset)})` : `₹${preset}`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                <span className="text-sm font-medium text-emerald-900">
                  Change to Return
                </span>
                <span className="text-2xl font-bold text-emerald-700">
                  {formatINR(cashChange)}
                </span>
              </div>
            </div>
          )}

          {tab === "SPLIT" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    QR / UPI Amount (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={remaining}
                    step="0.01"
                    value={splitQrAmount}
                    onChange={(e) => {
                      const qrVal = round2(Number(e.target.value) || 0);
                      setSplitQrAmount(e.target.value);
                      const autoCash = round2(Math.max(0, remaining - qrVal));
                      setSplitCashAmount(String(autoCash));
                      setSplitCashTendered(String(autoCash));
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Cash Amount (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={remaining}
                    step="0.01"
                    value={splitCashAmount}
                    onChange={(e) => {
                      setSplitCashAmount(e.target.value);
                      setSplitCashTendered(e.target.value);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    UPI Gateway Ref
                  </label>
                  <input
                    type="text"
                    value={gatewayRef}
                    onChange={(e) => setGatewayRef(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Cash Tendered (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={splitCashTendered}
                    onChange={(e) => setSplitCashTendered(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-100 flex items-center justify-between text-xs">
                <span>
                  Split Total:{" "}
                  <strong>{formatINR(splitQrNum + splitCashNum)}</strong> /{" "}
                  {formatINR(remaining)}
                </span>
                <span>
                  Cash Change: <strong>{formatINR(splitCashChange)}</strong>
                </span>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
              {error}
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSettle}
              className="flex-2 py-3 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting
                ? "Recording..."
                : tab === "QR"
                ? "Confirm UPI Webhook & Settle"
                : "Complete Settlement"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
