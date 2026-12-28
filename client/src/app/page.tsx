"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, GitBranch, GitPullRequest, ShieldAlert } from "lucide-react";
import { api, scoreBadgeClass, timeAgo, type DashboardResponse } from "@/lib/api";

export default function DashboardPage() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getDashboard()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load dashboard"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="p-8 space-y-6">
        <h1 className="text-xl font-semibold">Dashboard</h1>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-xl border border-border-hairline bg-bg-surface animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl border border-border-hairline bg-bg-surface animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8">
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300">
          <p className="font-medium mb-1">Could not reach the API service</p>
          <p className="font-mono text-xs opacity-90">{error}</p>
          <p className="text-xs text-text-secondary mt-2">
            Make sure <code className="font-mono">npm run dev:api</code> is running inside <code className="font-mono">RevIt/server</code>.
          </p>
        </div>
      </div>
    );
  }

  const stats = data?.stats ?? { totalRepos: 0, totalReviews: 0, totalIssues: 0 };

  return (
    <div className="p-8 space-y-8 max-w-6xl">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-text-secondary mt-1">Live summary of automated PR reviews and findings.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { label: "PRs reviewed", value: stats.totalReviews, icon: GitPullRequest },
          { label: "Issues found", value: stats.totalIssues, icon: AlertTriangle },
          { label: "Active repos", value: stats.totalRepos, icon: GitBranch },
        ].map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="rounded-xl border border-border-hairline bg-bg-surface p-5 flex items-center justify-between"
          >
            <div>
              <p className="text-xs font-mono uppercase tracking-wide text-text-tertiary">{label}</p>
              <p className="text-3xl font-semibold mt-1 tabular-nums">{value}</p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-bg-raised border border-border-hairline flex items-center justify-center text-brand">
              <Icon className="h-5 w-5" />
            </div>
          </div>
        ))}
      </div>

      <section className="space-y-3">
        <h2 className="text-xs font-mono uppercase tracking-wide text-text-tertiary">Recent reviews</h2>
        {!data?.recentPRs.length ? (
          <div className="rounded-xl border border-border-hairline bg-bg-surface p-8 text-center text-sm text-text-secondary">
            No reviews yet. Open or update a PR on a connected repository to trigger one.
          </div>
        ) : (
          <div className="space-y-2.5">
            {data.recentPRs.map((pr) => (
              <Link
                key={pr.id}
                href={`/repo/${pr.repository.id}/pr/${pr.prNumber}`}
                className="block rounded-xl border border-border-hairline bg-bg-surface hover:bg-bg-raised hover:border-brand/40 transition-colors p-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {pr.prTitle || `PR #${pr.prNumber}`}
                    </p>
                    <p className="text-xs font-mono text-text-tertiary mt-1">
                      {pr.repository.owner}/{pr.repository.name} · #{pr.prNumber}
                      {pr.prAuthor ? ` · by ${pr.prAuthor}` : ""} · {pr._count.issues} issue
                      {pr._count.issues === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-xs font-mono px-2.5 py-1 rounded-full border ${scoreBadgeClass(pr.score)}`}
                    >
                      {pr.score !== null ? `${pr.score}/100` : "—"}
                    </span>
                    <span className="text-xs font-mono text-text-tertiary w-16 text-right">
                      {timeAgo(pr.createdAt)}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-border-hairline bg-bg-surface p-5">
          <div className="flex items-center gap-2 mb-4">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-medium">Most common issues</h2>
          </div>
          {!data?.commonIssues.length ? (
            <p className="text-sm text-text-tertiary">No issues flagged yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {data.commonIssues.slice(0, 6).map((item, idx) => (
                <li key={idx} className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate text-text-secondary" title={item.problem}>
                    {item.problem}
                  </span>
                  <span className="shrink-0 font-mono text-xs px-2 py-0.5 rounded bg-bg-raised text-brand border border-border-hairline">
                    {item.count}×
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border-hairline bg-bg-surface p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-medium">Connected repos</h2>
            </div>
            <Link href="/repos" className="text-xs font-mono text-brand hover:underline">
              View all →
            </Link>
          </div>
          {!data?.activeRepos.length ? (
            <p className="text-sm text-text-tertiary">Install the GitHub App on a repo to see it here.</p>
          ) : (
            <ul className="space-y-2.5">
              {data.activeRepos.slice(0, 6).map((repo) => (
                <li key={repo.id}>
                  <Link
                    href={`/repo/${repo.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 hover:bg-bg-raised transition-colors"
                  >
                    <span className="font-mono text-sm truncate">
                      {repo.owner}/{repo.name}
                    </span>
                    <span className="text-xs font-mono text-text-tertiary shrink-0">
                      {repo._count.reviews} review{repo._count.reviews === 1 ? "" : "s"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
