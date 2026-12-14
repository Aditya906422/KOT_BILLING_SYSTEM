"use client";

import React, { useState } from "react";
import { LockKeyhole, ShieldAlert, X } from "lucide-react";

interface ManagerPinModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  onClose: () => void;
  onConfirm: (pin: string, reason: string) => Promise<void>;
}

export function ManagerPinModal({
  isOpen,
  title,
  description,
  requireReason = true,
  reasonLabel = "Mandatory Reason (Logged to Audit Trail)",
  reasonPlaceholder = "e.g. Guest cancelled dish before preparation",
  onClose,
  onConfirm,
}: ManagerPinModalProps) {
  const [pin, setPin] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(pin)) {
      setError("Enter a valid 4-digit Manager/Owner PIN");
      return;
    }
    if (requireReason && reason.trim().length < 3) {
      setError("Please provide a reason (at least 3 characters)");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await onConfirm(pin, reason.trim());
      setPin("");
      setReason("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authorization failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <LockKeyhole className="w-5 h-5 text-amber-400" />
            <h3 className="font-semibold text-base">{title}</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-sm text-slate-600">{description}</p>

          {requireReason && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {reasonLabel}
              </label>
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={reasonPlaceholder}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Manager / Owner 4-Digit PIN
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="••••"
              className="w-full px-4 py-3 rounded-xl border border-slate-300 text-center text-xl tracking-[0.6em] font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
              autoFocus
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Demo Manager PIN: 2222 | Owner PIN: 1111
            </p>
          </div>

          {error && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-medium text-sm hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold text-sm"
            >
              {loading ? "Verifying..." : "Authorize & Proceed"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
