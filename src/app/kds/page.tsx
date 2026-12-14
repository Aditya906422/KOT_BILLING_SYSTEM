"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChefHat, Clock, Flame, Radio, CheckCircle2 } from "lucide-react";
import { AppNav } from "@/components/AppNav";
import { useAuth } from "@/components/AuthContext";

interface KdsKot {
  id: string;
  kotNumber: number;
  tableNumber: string;
  status: "OPEN" | "PREPARING" | "SERVED" | "BILLED" | "VOID";
  createdAt: string;
  itemsJson: Array<{
    name: string;
    qty: number;
    notes?: string;
  }>;
  waiter: { name: string };
}

export default function KdsPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [kots, setKots] = useState<KdsKot[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/");
    }
  }, [authLoading, user, router]);

  const fetchActiveKots = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/kots?active=true", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setKots(data.kots || []);
      }
    } catch {
      // ignore
    }
  }, [user]);

  // Live 1s timer tick for color-coded order age
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // WebSocket real-time KDS stream + fallback polling
  useEffect(() => {
    if (!user) return;
    fetchActiveKots();

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connectWs = () => {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${protocol}//${window.location.host}/ws/kds`);

      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        reconnectTimer = setTimeout(connectWs, 4000);
      };
      ws.onerror = () => {
        setWsConnected(false);
      };
      ws.onmessage = () => {
        fetchActiveKots();
      };
    };

    connectWs();
    const poll = setInterval(fetchActiveKots, 10000);

    return () => {
      clearInterval(poll);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [user, fetchActiveKots]);

  const handleToggleStatus = async (
    kotId: string,
    nextStatus: "PREPARING" | "SERVED"
  ) => {
    const res = await fetch(`/api/kots/${kotId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      fetchActiveKots();
    }
  };

  if (authLoading || !user) return null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <AppNav dark />

      <main className="flex-1 p-5 max-w-[1600px] w-full mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
              <ChefHat className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">
                Kitchen Display System (KDS)
              </h1>
              <p className="text-xs text-slate-400">
                Sorted by order age • {kots.length} active ticket
                {kots.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>

          <div
            className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-2 border ${
              wsConnected
                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                : "bg-slate-800 text-slate-400 border-slate-700"
            }`}
          >
            <Radio
              className={`w-3.5 h-3.5 ${wsConnected ? "animate-pulse" : ""}`}
            />
            {wsConnected ? "Live WebSocket Connected" : "Auto-Sync Polling"}
          </div>
        </div>

        {kots.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <h2 className="text-lg font-semibold">All Caught Up!</h2>
            <p className="text-sm text-slate-400">
              No active KOTs in the kitchen queue right now.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {kots.map((kot) => {
              const elapsedSec = Math.max(
                0,
                Math.floor((nowMs - new Date(kot.createdAt).getTime()) / 1000)
              );
              const mins = Math.floor(elapsedSec / 60);
              const secs = elapsedSec % 60;
              const ageColor =
                mins >= 15
                  ? "border-red-500 bg-red-950/25"
                  : mins >= 8
                  ? "border-amber-500 bg-amber-950/20"
                  : "border-emerald-500/50 bg-slate-900";
              const timerBadge =
                mins >= 15
                  ? "bg-red-500/20 text-red-400 animate-pulse"
                  : mins >= 8
                  ? "bg-amber-500/20 text-amber-400"
                  : "bg-emerald-500/20 text-emerald-400";

              return (
                <div
                  key={kot.id}
                  className={`rounded-2xl border-2 p-4 flex flex-col justify-between gap-4 ${ageColor}`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                          KOT #{kot.kotNumber} • {kot.waiter.name}
                        </div>
                        <div className="text-lg font-bold text-white">
                          Table {kot.tableNumber}
                        </div>
                      </div>
                      <div
                        className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold flex items-center gap-1 ${timerBadge}`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        {String(mins).padStart(2, "0")}:
                        {String(secs).padStart(2, "0")}
                      </div>
                    </div>

                    <div className="border-t border-slate-800 pt-3 space-y-2">
                      {kot.itemsJson.map((item, idx) => (
                        <div key={idx} className="text-sm">
                          <div className="flex items-start gap-2 font-semibold text-slate-100">
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-amber-400 text-xs font-bold">
                              {item.qty}×
                            </span>
                            <span>{item.name}</span>
                          </div>
                          {item.notes && (
                            <p className="text-xs text-amber-300/90 ml-8 mt-0.5 italic">
                              Note: {item.notes}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-800">
                    {kot.status === "OPEN" && (
                      <button
                        onClick={() => handleToggleStatus(kot.id, "PREPARING")}
                        className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                      >
                        <Flame className="w-4 h-4" />
                        Start Preparing
                      </button>
                    )}
                    {kot.status === "PREPARING" && (
                      <button
                        onClick={() => handleToggleStatus(kot.id, "SERVED")}
                        className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Mark Served
                      </button>
                    )}
                    {kot.status === "SERVED" && (
                      <div className="w-full py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-center text-xs font-bold uppercase tracking-wider">
                        Served • Ready for Billing
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
