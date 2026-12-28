"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GitBranch, CheckCircle2, AlertCircle } from "lucide-react";
import { api, timeAgo, type RepoSummary } from "@/lib/api";

export default function ReposPage() {
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getRepos()
      .then(setRepos)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load repositories"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-8 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Repositories</h1>
        <p className="text-sm text-text-secondary mt-1">
          {loading
            ? "Loading..."
            : `${repos.length} connected ${repos.length === 1 ? "repository" : "repositories"}`}
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      )}

      {!loading && !error && repos.length === 0 && (
        <div className="rounded-xl border border-border-hairline bg-bg-surface p-8 text-center text-sm text-text-secondary">
          No repositories yet. Install your GitHub App on a repository to start reviewing PRs.
        </div>
      )}

      <div className="space-y-3">
        {repos.map((repo) => (
          <Link
            key={repo.id}
            href={`/repo/${repo.id}`}
            className="flex items-center justify-between gap-4 rounded-xl border border-border-hairline bg-bg-surface hover:bg-bg-raised hover:border-brand/40 transition-colors p-4"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-lg bg-bg-raised border border-border-hairline flex items-center justify-center text-brand shrink-0">
                <GitBranch className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="font-mono text-sm font-medium truncate">
                  {repo.owner}/{repo.name}
                </p>
                <p className="text-xs text-text-tertiary mt-0.5">
                  Added {timeAgo(repo.createdAt)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 shrink-0">
              {repo.installationId ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> App active
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-400">
                  <AlertCircle className="h-3.5 w-3.5" /> Uninstalled
                </span>
              )}
              <span className="text-xs font-mono text-text-secondary">
                {repo._count.reviews} review{repo._count.reviews === 1 ? "" : "s"}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
