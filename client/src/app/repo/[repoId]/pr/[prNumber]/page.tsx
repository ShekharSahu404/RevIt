"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Wand2,
} from "lucide-react";
import { api, scoreBadgeClass, timeAgo, type PRDetailResponse, type ReviewIssue } from "@/lib/api";

const SEVERITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };

function severityMeta(severity: string) {
  if (severity === "high") {
    return {
      icon: AlertOctagon,
      badge: "text-red-400 bg-red-500/10 border-red-500/25",
    };
  }
  if (severity === "medium") {
    return {
      icon: AlertTriangle,
      badge: "text-amber-400 bg-amber-500/10 border-amber-500/25",
    };
  }
  return {
    icon: CheckCircle2,
    badge: "text-emerald-400 bg-emerald-500/10 border-emerald-500/25",
  };
}

function IssueCard({
  issue,
  highlighted,
  onApplied,
}: {
  issue: ReviewIssue;
  highlighted: boolean;
  onApplied: (issueId: string, commitSha: string | null) => void;
}) {
  const [open, setOpen] = useState(highlighted || issue.severity === "high");
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (highlighted) {
      setOpen(true);
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlighted]);

  async function handleApply() {
    setApplying(true);
    setApplyError(null);
    try {
      const result = await api.applyIssueFix(issue.id);
      onApplied(issue.id, result.commitSha ?? null);
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : "Could not apply fix");
    } finally {
      setApplying(false);
    }
  }

  const isApplied = issue.status === "applied";
  const meta = severityMeta(issue.severity);
  const Icon = meta.icon;

  return (
    <div
      ref={cardRef}
      className={`rounded-xl border bg-bg-surface overflow-hidden ${
        highlighted ? "border-brand ring-1 ring-brand" : "border-border-hairline"
      }`}
    >
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-4 px-4 py-3.5 text-left cursor-pointer hover:bg-bg-raised/60 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className={`h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 ${meta.badge}`}>
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">{issue.problem}</p>
            <p className="font-mono text-xs text-text-tertiary mt-0.5">
              {issue.file}
              {issue.line > 0 ? `:${issue.line}` : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isApplied && (
            <span className="text-xs font-mono text-emerald-400">fixed</span>
          )}
          <span className="text-xs font-mono px-2 py-0.5 rounded-full border border-border-hairline text-text-secondary capitalize">
            {issue.category}
          </span>
          <span className={`text-xs font-mono px-2 py-0.5 rounded-full border capitalize ${meta.badge}`}>
            {issue.severity}
          </span>
          <ChevronDown
            className={`h-4 w-4 text-text-tertiary transition-transform ${open ? "rotate-180" : ""}`}
          />
        </div>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-3 border-t border-border-hairline bg-bg-raised/40 space-y-3">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-wide text-text-tertiary mb-1">
              Problem
            </p>
            <p className="text-sm text-text-primary leading-relaxed">{issue.problem}</p>
          </div>
          {issue.fix && (
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wide text-text-tertiary mb-1">
                Suggested fix
              </p>
              <p className="text-sm text-text-secondary leading-relaxed">{issue.fix}</p>
            </div>
          )}

          {issue.fix && (
            <div className="pt-2 border-t border-border-hairline flex items-center gap-3 flex-wrap">
              {isApplied ? (
                <span className="text-xs font-mono text-emerald-400">
                  Fix committed
                  {issue.appliedCommitSha ? ` · ${issue.appliedCommitSha.slice(0, 7)}` : ""}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleApply}
                  disabled={applying}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-white text-xs font-medium px-3 py-1.5 transition-colors cursor-pointer"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  {applying ? "Applying fix…" : "Apply fix to PR"}
                </button>
              )}
              {applyError && <span className="text-xs text-red-400">{applyError}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function PRDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const repoId = String(params.repoId ?? "");
  const prNumber = String(params.prNumber ?? "");
  const highlightedIssueId = searchParams.get("issue");

  const [review, setReview] = useState<PRDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!repoId || !prNumber) return;
    setLoading(true);
    api
      .getPRDetail(repoId, prNumber)
      .then(setReview)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load PR review"))
      .finally(() => setLoading(false));
  }, [repoId, prNumber]);

  function handleIssueApplied(issueId: string, commitSha: string | null) {
    setReview((prev) =>
      prev
        ? {
            ...prev,
            issues: prev.issues.map((item) =>
              item.id === issueId
                ? { ...item, status: "applied", appliedCommitSha: commitSha }
                : item,
            ),
          }
        : prev,
    );
  }

  const sortedIssues = useMemo(() => {
    return [...(review?.issues ?? [])].sort(
      (a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3),
    );
  }, [review]);

  return (
    <div className="p-8 space-y-6 max-w-4xl">
      <Link
        href={`/repo/${repoId}`}
        className="inline-flex items-center gap-1.5 text-xs font-mono text-text-tertiary hover:text-text-primary"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to repository
      </Link>

      {loading && <div className="h-40 rounded-xl border border-border-hairline bg-bg-surface animate-pulse" />}

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      )}

      {review && (
        <>
          <div className="rounded-xl border border-border-hairline bg-bg-surface p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <p className="font-mono text-xs text-text-tertiary">
                  {review.repository.owner}/{review.repository.name} · PR #{review.prNumber}
                  {review.prAuthor ? ` · by ${review.prAuthor}` : ""}
                  {review.commitSHA ? ` · ${review.commitSHA.slice(0, 7)}` : ""} ·{" "}
                  {timeAgo(review.createdAt)}
                </p>
                <h1 className="text-xl font-semibold mt-1">
                  {review.prTitle || `Pull Request #${review.prNumber}`}
                </h1>
              </div>
              <span
                className={`text-sm font-mono font-semibold px-3 py-1.5 rounded-full border ${scoreBadgeClass(review.score)}`}
              >
                {review.score !== null ? `${review.score}/100` : "N/A"}
              </span>
            </div>

            {review.summary && (
              <p className="text-sm text-text-secondary leading-relaxed border-t border-border-hairline pt-4">
                {review.summary}
              </p>
            )}
          </div>

          <section className="space-y-3">
            <h2 className="text-xs font-mono uppercase tracking-wide text-text-tertiary">
              Issues ({sortedIssues.length})
            </h2>
            {sortedIssues.length === 0 ? (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-6 text-sm text-emerald-300">
                No issues flagged — looks good to merge.
              </div>
            ) : (
              sortedIssues.map((issue) => (
                <IssueCard
                  key={issue.id}
                  issue={issue}
                  highlighted={highlightedIssueId === issue.id}
                  onApplied={handleIssueApplied}
                />
              ))
            )}
          </section>
        </>
      )}
    </div>
  );
}
