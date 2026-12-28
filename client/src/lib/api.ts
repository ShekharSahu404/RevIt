import { getSession } from "next-auth/react";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:3001";

export type UserProfile = {
  id: string;
  githubId: number;
  githubUsername: string;
  githubAvatar: string | null;
  email: string | null;
  plan: string;
};

export type RepoSummary = {
  id: string;
  owner: string;
  name: string;
  installationId: number | null;
  createdAt: string;
  _count: { reviews: number };
};

export type PRListItem = {
  id: string;
  prNumber: number;
  prTitle: string | null;
  prAuthor: string | null;
  commitSHA: string | null;
  summary: string | null;
  score: number | null;
  createdAt: string;
  _count: { issues: number };
};

export type RecentPR = PRListItem & {
  repository: { id: string; owner: string; name: string };
};

export type CommonIssue = {
  problem: string;
  count: number;
};

export type DashboardResponse = {
  stats: {
    totalRepos: number;
    totalReviews: number;
    totalIssues: number;
  };
  recentPRs: RecentPR[];
  activeRepos: RepoSummary[];
  commonIssues: CommonIssue[];
};

export type ReviewIssue = {
  id: string;
  reviewId: string;
  file: string;
  line: number;
  category: string;
  severity: string;
  problem: string;
  fix: string;
  status: string;
  appliedCommitSha?: string | null;
  createdAt: string;
};

export type DeploymentFix = {
  id: string;
  deploymentId: string;
  status: string;
  commitSha: string | null;
  diff: string | null;
  createdAt: string;
};

export type DeploymentItem = {
  id: string;
  repositoryId: string;
  provider: string;
  status: string;
  deploymentId: string;
  prNumber: number | null;
  branch: string | null;
  cause: string | null;
  file: string | null;
  line: number | null;
  fix: string | null;
  createdAt: string;
  fixes: DeploymentFix[];
};

export type PRDetailResponse = {
  id: string;
  prNumber: number;
  prTitle: string | null;
  prAuthor: string | null;
  commitSHA: string | null;
  summary: string | null;
  score: number | null;
  createdAt: string;
  repository: { id: string; owner: string; name: string };
  issues: ReviewIssue[];
};

export type CodeGraphNode = {
  id: string;
  label: string;
  fullPath?: string;
  type: "repo" | "file";
  issueCount: number;
  severity: "none" | "high" | "medium" | "low";
  categories?: string[];
};

export type CodeGraphResponse = {
  nodes: CodeGraphNode[];
  edges: { id: string; source: string; target: string }[];
};

export type AIProvider = "openrouter" | "anthropic";

export type UserApiKeyItem = {
  id: string;
  name: string;
  provider: AIProvider;
  model: string | null;
  maskedKey: string;
  createdAt: string;
};

export type AIUsageSummary = {
  totalTokensThisMonth: number;
  inputTokensThisMonth: number;
  outputTokensThisMonth: number;
  totalReviewsThisMonth: number;
  avgTokensPerPR: number;
  usageOverTime: { date: string; tokens: number }[];
  platformReviewsUsed: number;
  platformReviewsRemaining: number;
  platformFreeLimit: number;
};

export type AIUsageResponse = {
  keys: UserApiKeyItem[];
  usage: AIUsageSummary;
};

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const session = await getSession();
  const headers: Record<string, string> = { ...extra };
  if (session?.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  return headers;
}

async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    cache: "no-store",
    headers: await authHeaders(),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

async function apiPost<T>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: await authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

async function apiDelete(path: string): Promise<void> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: "DELETE",
    headers: await authHeaders(),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
}

export const api = {
  getMe: () => apiGet<UserProfile>("/api/user/me"),
  getDashboard: () => apiGet<DashboardResponse>("/api/dashboard"),
  getRepos: () => apiGet<RepoSummary[]>("/api/repos"),
  getRepoPRs: (repoId: string) => apiGet<PRListItem[]>(`/api/repos/${repoId}/prs`),
  getPRDetail: (repoId: string, prNumber: string | number) =>
    apiGet<PRDetailResponse>(`/api/repos/${repoId}/prs/${prNumber}`),
  getRepoCodeGraph: (repoId: string) =>
    apiGet<CodeGraphResponse>(`/api/repos/${repoId}/code-graph`),
  getRepoDeployments: (repoId: string) =>
    apiGet<DeploymentItem[]>(`/api/repos/${repoId}/deployments`),
  fixDeployment: (deploymentId: string) =>
    apiPost<{ commitSha: string | null; diff: string | null }>(
      `/api/deployments/${deploymentId}/fix`,
      {},
    ),
  applyIssueFix: (issueId: string) =>
    apiPost<{ commitSha: string | null; explanation?: string | null; alreadyApplied?: boolean }>(
      `/api/issues/${issueId}/apply-fix`,
      {},
    ),
  getAIUsage: () => apiGet<AIUsageResponse>("/api/ai-usage"),
  addApiKey: (payload: {
    name: string;
    key: string;
    provider: AIProvider;
    model?: string;
  }) => apiPost<UserApiKeyItem>("/api/ai-usage/keys", payload),
  deleteApiKey: (id: string) => apiDelete(`/api/ai-usage/keys/${id}`),
};

export function scoreBadgeClass(score: number | null): string {
  if (score === null) return "text-text-secondary bg-bg-raised border-border-hairline";
  if (score >= 80) return "text-emerald-400 bg-emerald-500/10 border-emerald-500/25";
  if (score >= 55) return "text-amber-400 bg-amber-500/10 border-amber-500/25";
  return "text-red-400 bg-red-500/10 border-red-500/25";
}

export function timeAgo(dateStr: string): string {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "yesterday";
  return `${days}d ago`;
}
