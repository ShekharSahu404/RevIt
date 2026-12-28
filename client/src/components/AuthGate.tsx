"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { Sidebar } from "@/components/Sidebar";
import { api } from "@/lib/api";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { status } = useSession();
  const [bootstrapped, setBootstrapped] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const isLoginPage = pathname === "/login";

  useEffect(() => {
    if (isLoginPage) return;
    if (status === "unauthenticated") {
      router.replace("/login");
    }
  }, [isLoginPage, status, router]);

  useEffect(() => {
    if (isLoginPage || status !== "authenticated" || bootstrapped) return;

    let cancelled = false;
    api
      .getMe()
      .then(() => {
        if (!cancelled) {
          setBootstrapError(null);
          setBootstrapped(true);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setBootstrapError(err instanceof Error ? err.message : "Failed to sync user account");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isLoginPage, status, bootstrapped]);

  if (isLoginPage) {
    return <>{children}</>;
  }

  if (status === "loading" || status === "unauthenticated") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-base text-sm font-mono text-text-tertiary">
        Loading session…
      </div>
    );
  }

  if (bootstrapError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-base p-6">
        <div className="max-w-md rounded-xl border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300 space-y-2">
          <p className="font-medium">Signed in, but could not sync with the API</p>
          <p className="font-mono text-xs opacity-90">{bootstrapError}</p>
          <p className="text-xs text-text-secondary">
            Make sure <code className="font-mono">npm run dev:api</code> is running and the{" "}
            <code className="font-mono">User</code> Prisma migration has been applied.
          </p>
        </div>
      </div>
    );
  }

  if (!bootstrapped) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg-base text-sm font-mono text-text-tertiary">
        Syncing account…
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <main className="flex-1 min-w-0 overflow-x-hidden">{children}</main>
    </div>
  );
}
