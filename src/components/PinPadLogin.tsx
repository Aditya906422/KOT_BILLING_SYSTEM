"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Delete, KeyRound, ShieldAlert, UtensilsCrossed } from "lucide-react";
import { useAuth } from "./AuthContext";

const DEMO_USERS = [
  { username: "cashier", label: "Cashier", name: "Rohan Verma", hint: "PIN: 3333" },
  { username: "waiter", label: "Waiter", name: "Karan Singh", hint: "PIN: 4444" },
  { username: "manager", label: "Manager", name: "Priya Nair", hint: "PIN: 2222" },
  { username: "owner", label: "Owner", name: "Aditya Das", hint: "PIN: 1111" },
];

export function PinPadLogin() {
  const router = useRouter();
  const { refreshAuth } = useAuth();
  const [username, setUsername] = useState("cashier");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleDigit = (digit: string) => {
    if (pin.length < 4) {
      setPin((prev) => prev + digit);
      setError(null);
    }
  };

  const handleBackspace = () => {
    setPin((prev) => prev.slice(0, -1));
    setError(null);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (pin.length !== 4) {
      setError("Enter your 4-digit PIN");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, pin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Login failed");
        setPin("");
        return;
      }

      await refreshAuth();
      if (data.user?.role === "OWNER") {
        router.push("/dashboard");
      } else {
        router.push("/pos");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-6 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-lg shadow-emerald-600/30">
            <UtensilsCrossed className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">
            Spice Route KOT & Cash POS
          </h1>
          <p className="text-xs text-slate-400">
            Zero-leakage billing anchored to immutable Kitchen Order Tickets
          </p>
        </div>

        {/* Quick Role Selector */}
        <div className="grid grid-cols-2 gap-2">
          {DEMO_USERS.map((u) => {
            const active = username === u.username;
            return (
              <button
                key={u.username}
                type="button"
                onClick={() => {
                  setUsername(u.username);
                  setPin("");
                  setError(null);
                }}
                className={`p-2.5 rounded-xl border text-left transition-all ${
                  active
                    ? "bg-emerald-600/15 border-emerald-500 text-white"
                    : "bg-slate-800/60 border-slate-700 text-slate-300 hover:bg-slate-800"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                    {u.label}
                  </span>
                  <span className="text-[10px] text-slate-400">{u.hint}</span>
                </div>
                <div className="text-sm font-medium mt-0.5">{u.name}</div>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Staff Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
              placeholder="e.g. cashier"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              4-Digit POS PIN
            </label>
            <div className="flex justify-center gap-3 py-2">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={`w-12 h-12 rounded-xl border-2 flex items-center justify-center text-xl font-bold ${
                    pin.length > idx
                      ? "border-emerald-500 bg-emerald-500/10 text-emerald-400"
                      : "border-slate-700 bg-slate-800/50 text-slate-600"
                  }`}
                >
                  {pin.length > idx ? "•" : ""}
                </div>
              ))}
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Touch Keypad */}
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-lg font-semibold transition-all"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPin("")}
              className="h-12 rounded-xl bg-slate-800/60 hover:bg-slate-700 text-xs font-semibold text-slate-400"
            >
              CLEAR
            </button>
            <button
              type="button"
              onClick={() => handleDigit("0")}
              className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-lg font-semibold transition-all"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              className="h-12 rounded-xl bg-slate-800/60 hover:bg-slate-700 flex items-center justify-center text-slate-300"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>

          <button
            type="submit"
            disabled={submitting || pin.length !== 4}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <KeyRound className="w-4 h-4" />
            {submitting ? "Signing In..." : "Sign In to POS"}
          </button>
        </form>
      </div>
    </div>
  );
}
