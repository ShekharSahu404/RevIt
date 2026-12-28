"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { GitBranch, LayoutDashboard, Sparkles, Code2, LogOut } from "lucide-react";

const navItems = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/repos", label: "Repos", icon: GitBranch },
  { href: "/ai-usage", label: "AI Usage", icon: Sparkles },
];

export function Sidebar() {
  const pathname = usePathname();
  const { data: session } = useSession();

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/repos") return pathname.startsWith("/repos") || pathname.startsWith("/repo/");
    return pathname.startsWith(href);
  };

  return (
    <aside className="w-60 shrink-0 border-r border-border-hairline bg-bg-surface flex flex-col min-h-screen">
      <div className="px-5 py-5 border-b border-border-hairline flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand/15 text-brand border border-brand/25">
          <Code2 className="h-4 w-4" />
        </div>
        <div>
          <p className="font-mono text-sm font-semibold tracking-tight text-text-primary">RevIt</p>
          <p className="text-[11px] text-text-tertiary">AI Code Reviewer</p>
        </div>
      </div>

      <nav className="flex-1 p-3 flex flex-col gap-1">
        {navItems.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
                active
                  ? "bg-bg-raised text-text-primary border border-border-hairline"
                  : "text-text-secondary hover:text-text-primary hover:bg-bg-raised/60 border border-transparent"
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? "text-brand" : ""}`} />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-border-hairline p-4 space-y-3">
        {session?.user && (
          <div className="flex items-center gap-2.5 min-w-0">
            {session.user.image ? (
              <img
                src={session.user.image}
                alt={session.user.name ?? "GitHub avatar"}
                className="h-7 w-7 rounded-full border border-border-hairline shrink-0"
              />
            ) : (
              <div className="h-7 w-7 rounded-full bg-bg-raised border border-border-hairline shrink-0" />
            )}
            <p className="text-xs font-mono text-text-secondary truncate">
              {session.user.name ?? session.user.email ?? "Signed in"}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => signOut({ callbackUrl: "/login" })}
          className="w-full flex items-center justify-center gap-2 rounded-lg border border-border-hairline bg-bg-raised/60 hover:bg-bg-raised text-xs text-text-secondary hover:text-text-primary py-1.5 px-3 transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </aside>
  );
}
