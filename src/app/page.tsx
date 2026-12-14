"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthContext";
import { PinPadLogin } from "@/components/PinPadLogin";

export default function HomePage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) {
      if (user.role === "OWNER") {
        router.replace("/dashboard");
      } else {
        router.replace("/pos");
      }
    }
  }, [loading, user, router]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center text-sm">
        Loading POS session...
      </div>
    );
  }

  return <PinPadLogin />;
}
