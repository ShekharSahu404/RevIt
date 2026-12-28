"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, GitPullRequest, Wrench } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  api,
  scoreBadgeClass,
  timeAgo,
  type CodeGraphResponse,
  type DeploymentItem,
  type PRListItem,
  type RepoSummary,
} from "@/lib/api";

type TabId = "reviews" | "hotspots" | "deployments" | "analytics";

const SEVERITY_DOT: Record<string, string> = {
  high: "bg-red-500",
  medium: "bg-amber-500",
  low: "bg-emerald-500",
  none: "bg-brand",
};

const SEVERITY_BAR: Record<string, string> = {
  high: "bg-red-500/70",
  medium: "bg-amber-500/70",
  low: "bg-emerald-500/70",
};

export default function RepoDetailPage() {
  const params = useParams();
  const repoId = String(params.repoId ?? "");

  const [tab, setTab] = useState<TabId>("reviews");
  const [repo, setRepo] = useState<RepoSummary | null>(null);
  const [prs, setPrs] = useState<PRListItem[]>([]);
  const [graph, setGraph] = useState<CodeGraphResponse | null>(null);
  const [deployments, setDeployments] = useState<DeploymentItem[]>([]);
  const [fixingId, setFixingId] = useState<string | null>(null);
  const [fixError, setFixError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!repoId) return;
    setLoading(true);
    Promise.all([
      api.getRepos(),
      api.getRepoPRs(repoId),
      api.getRepoCodeGraph(repoId),
      api.getRepoDeployments(repoId),
    ])
      .then(([allRepos, repoPRs, codeGraph, repoDeployments]) => {
        setRepo(allRepos.find((r) => r.id === repoId) ?? null);
        setPrs(repoPRs);
        setGraph(codeGraph);
        setDeployments(repoDeployments);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load repository"))
      .finally(() => setLoading(false));
  }, [repoId]);

  async function handleFixDeployment(deployment: DeploymentItem) {
    setFixingId(deployment.id);
    setFixError(null);
    try {
      const result = await api.fixDeployment(deployment.id);
      setDeployments((prev) =>
        prev.map((d) =>
          d.id === deployment.id
            ? {
                ...d,
                fixes: [
                  {
                    id: Date.now().toString(),
                    deploymentId: d.id,
                    status: result.commitSha ? "applied" : "failed",
                    commitSha: result.commitSha,
                    diff: result.diff,
                    createdAt: new Date().toISOString(),
                  },
                  ...d.fixes,
                ],
              }
            : d,
        ),
      );
    } catch (err) {
      setFixError(err instanceof Error ? err.message : "Failed to apply deployment fix");
    } finally {
      setFixingId(null);
    }
  }

  const fileHotspots = useMemo(() => {
    return (graph?.nodes ?? [])
      .filter((n) => n.type === "file")
      .sort((a, b) => b.issueCount - a.issueCount);
  }, [graph]);

  const maxIssues = Math.max(...fileHotspots.map((f) => f.issueCount), 1);

  const reviewsOverTime = useMemo(() => {
    const counts = new Map<string, number>();
    for (const pr of [...prs].reverse()) {
      const day = new Date(pr.createdAt).toLocaleDateString("en-US", {
        month: "short",
        day: "2-digit",
      });
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([date, count]) => ({ date, count }));
  }, [prs]);

  return (
    <div className="p-8 space-y-6 max-w-5xl">
      <div>
        <Link
          href="/repos"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-text-tertiary hover:text-text-primary mb-3"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to repos
        </Link>
        <h1 className="text-xl font-semibold font-mono tracking-tight">
          {repo ? `${repo.owner}/${repo.name}` : "Repository"}
        </h1>
        <p className="text-sm text-text-secondary mt-1">
          {loading ? "Loading..." : `${prs.length} PR review${prs.length === 1 ? "" : "s"}`}
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="flex border-b border-border-hairline gap-2 overflow-x-auto">
        {(
          [
            { id: "reviews", label: "Reviews" },
            { id: "hotspots", label: "Issue Hotspots" },
            { id: "deployments", label: `Deployments (${deployments.length})` },
            { id: "analytics", label: "Analytics" },
          ] as { id: TabId; label: string }[]
        ).map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              tab === item.id
                ? "border-brand text-text-primary"
                : "border-transparent text-text-secondary hover:text-text-primary"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {!loading && tab === "reviews" && (
        <div className="space-y-3">
          {prs.length === 0 ? (
            <div className="rounded-xl border border-border-hairline bg-bg-surface p-8 text-center text-sm text-text-secondary">
              <GitPullRequest className="h-6 w-6 mx-auto mb-2 text-text-tertiary" />
              No PR reviews recorded for this repository yet.
            </div>
          ) : (
            prs.map((pr) => (
              <Link
                key={pr.id}
                href={`/repo/${repoId}/pr/${pr.prNumber}`}
                className="block rounded-xl border border-border-hairline bg-bg-surface hover:bg-bg-raised hover:border-brand/40 transition-colors p-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {pr.prTitle || `PR #${pr.prNumber}`}
                    </p>
                    <p className="text-xs font-mono text-text-tertiary mt-1">
                      #{pr.prNumber}
                      {pr.prAuthor ? ` · ${pr.prAuthor}` : ""}
                      {pr.commitSHA ? ` · ${pr.commitSHA.slice(0, 7)}` : ""} · {pr._count.issues} issue
                      {pr._count.issues === 1 ? "" : "s"} · {timeAgo(pr.createdAt)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-mono px-2.5 py-1 rounded-full border ${scoreBadgeClass(pr.score)}`}
                  >
                    {pr.score !== null ? `${pr.score}/100` : "—"}
                  </span>
                </div>
                {pr.summary && (
                  <p className="text-xs text-text-secondary mt-2.5 line-clamp-2">{pr.summary}</p>
                )}
              </Link>
            ))
          )}
        </div>
      )}

      {!loading && tab === "hotspots" && (
        <div className="rounded-xl border border-border-hairline bg-bg-surface p-5">
          {fileHotspots.length === 0 ? (
            <p className="text-sm text-text-secondary py-6 text-center">
              No file hotspots yet — once reviews flag issues, the most-flagged files appear here.
            </p>
          ) : (
            <div className="space-y-4">
              {fileHotspots.map((file) => (
                <div key={file.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`h-2 w-2 rounded-full shrink-0 ${SEVERITY_DOT[file.severity]}`} />
                      <span className="font-mono text-sm truncate" title={file.fullPath}>
                        {file.fullPath ?? file.label}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-text-secondary shrink-0">
                      {file.issueCount} issue{file.issueCount === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-bg-raised overflow-hidden">
                    <div
                      className={`h-full rounded-full ${SEVERITY_BAR[file.severity] ?? "bg-brand/70"}`}
                      style={{ width: `${(file.issueCount / maxIssues) * 100}%` }}
                    />
                  </div>
                  {file.categories && file.categories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {file.categories.map((cat) => (
                        <span
                          key={cat}
                          className="text-[11px] font-mono px-2 py-0.5 rounded-full border border-border-hairline text-text-tertiary capitalize"
                        >
                          {cat}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && tab === "deployments" && (
        <div className="space-y-3">
          {fixError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
              {fixError}
            </div>
          )}
          {deployments.length === 0 ? (
            <div className="rounded-xl border border-border-hairline bg-bg-surface p-8 text-center text-sm text-text-secondary">
              No CI/CD workflow failures recorded yet. Subscribe your GitHub App to{" "}
              <code className="font-mono">Workflow run</code> events to track failures here.
            </div>
          ) : (
            deployments.map((d) => {
              const appliedFix = d.fixes.find((f) => f.status === "applied");
              const isFixing = fixingId === d.id;
              return (
                <div
                  key={d.id}
                  className="rounded-xl border border-border-hairline bg-bg-surface p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="h-2 w-2 rounded-full bg-red-500" />
                        <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-bg-raised border border-border-hairline text-text-secondary capitalize">
                          {d.provider.replace("_", " ")}
                        </span>
                        {d.branch && (
                          <span className="text-xs font-mono text-text-tertiary">{d.branch}</span>
                        )}
                        {d.prNumber && (
                          <span className="text-xs font-mono text-text-tertiary">PR #{d.prNumber}</span>
                        )}
                        <span className="text-xs font-mono text-text-tertiary">
                          run {d.deploymentId} · {timeAgo(d.createdAt)}
                        </span>
                      </div>
                      {d.file && (
                        <p className="text-xs font-mono text-brand">
                          {d.file}
                          {d.line ? `:${d.line}` : ""}
                        </p>
                      )}
                    </div>

                    {appliedFix ? (
                      <span className="text-xs font-mono text-emerald-400">
                        Fixed{appliedFix.commitSha ? ` · ${appliedFix.commitSha.slice(0, 7)}` : ""}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleFixDeployment(d)}
                        disabled={isFixing || !d.fix}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-white text-xs font-medium px-3 py-1.5 transition-colors cursor-pointer"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                        {isFixing ? "Fixing…" : "Fix the issue"}
                      </button>
                    )}
                  </div>

                  {d.cause && (
                    <div className="pt-2 border-t border-border-hairline">
                      <p className="text-[11px] font-mono uppercase tracking-wide text-text-tertiary mb-1">
                        Cause
                      </p>
                      <p className="text-sm text-text-primary">{d.cause}</p>
                    </div>
                  )}
                  {d.fix && (
                    <div>
                      <p className="text-[11px] font-mono uppercase tracking-wide text-text-tertiary mb-1">
                        Suggested fix
                      </p>
                      <p className="text-sm text-text-secondary">{d.fix}</p>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {!loading && tab === "analytics" && (
        <div className="rounded-xl border border-border-hairline bg-bg-surface p-6">
          <h2 className="text-sm font-medium mb-1">Reviews over time</h2>
          <p className="text-xs text-text-tertiary mb-6">PR reviews completed per day</p>
          {reviewsOverTime.length === 0 ? (
            <p className="text-sm text-text-secondary py-10 text-center">No review data yet.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={reviewsOverTime}>
                  <CartesianGrid stroke="#232732" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: "#687086", fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: "#687086", fontSize: 11 }} axisLine={false} tickLine={false} width={28} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#181b22",
                      border: "1px solid #232732",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Area type="monotone" dataKey="count" stroke="#6366f1" fill="#6366f1" fillOpacity={0.2} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
