"use client";

import { useEffect, useState } from "react";
import { KeyRound, Plus, Sparkles, Trash2 } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, type AIProvider, type AIUsageResponse } from "@/lib/api";

const PROVIDERS: { id: AIProvider; label: string; placeholder: string }[] = [
  { id: "openrouter", label: "OpenRouter", placeholder: "sk-or-v1-..." },
  { id: "anthropic", label: "Anthropic", placeholder: "sk-ant-api03-..." },
];

export default function AIUsagePage() {
  const [data, setData] = useState<AIUsageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [provider, setProvider] = useState<AIProvider>("openrouter");
  const [model, setModel] = useState("");
  const [keyValue, setKeyValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const activeProvider = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  useEffect(() => {
    api
      .getAIUsage()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load AI usage"))
      .finally(() => setLoading(false));
  }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !keyValue.trim()) return;
    if (provider === "openrouter" && !model.trim()) {
      setFormError("Model slug is required for OpenRouter keys.");
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const saved = await api.addApiKey({
        name: name.trim(),
        key: keyValue.trim(),
        provider,
        model: model.trim() || undefined,
      });
      setData((prev) => (prev ? { ...prev, keys: [saved, ...prev.keys] } : prev));
      setName("");
      setKeyValue("");
      setModel("");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save API key");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      await api.deleteApiKey(id);
      setData((prev) =>
        prev ? { ...prev, keys: prev.keys.filter((k) => k.id !== id) } : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete API key");
    } finally {
      setDeletingId(null);
    }
  }

  const usage = data?.usage;
  const keys = data?.keys ?? [];
  const hasOwnKey = keys.length > 0;
  const quotaPct = usage?.platformFreeLimit
    ? Math.min(100, Math.round((usage.platformReviewsUsed / usage.platformFreeLimit) * 100))
    : 0;

  return (
    <div className="p-8 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">AI Usage &amp; API Keys</h1>
        <p className="text-sm text-text-secondary mt-1">
          Bring your own OpenRouter or Anthropic key (AES-256-GCM encrypted) and track monthly token burn.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-border-hairline bg-bg-surface p-5 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-brand/15 border border-brand/25 text-brand flex items-center justify-center">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-medium">
              {hasOwnKey ? "Using your own API key" : "Free platform quota"}
            </p>
            <p className="text-xs text-text-tertiary mt-0.5">
              {hasOwnKey
                ? "Reviews bill your most recently added key automatically."
                : `${usage?.platformReviewsUsed ?? 0} of ${usage?.platformFreeLimit ?? 5} free platform reviews used`}
            </p>
          </div>
        </div>
        {!hasOwnKey && (
          <div className="w-48 h-2 rounded-full bg-bg-raised overflow-hidden">
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{ width: `${quotaPct}%` }}
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Total tokens", value: (usage?.totalTokensThisMonth ?? 0).toLocaleString() },
          { label: "Input tokens", value: (usage?.inputTokensThisMonth ?? 0).toLocaleString() },
          { label: "Output tokens", value: (usage?.outputTokensThisMonth ?? 0).toLocaleString() },
          { label: "Avg tokens / PR", value: (usage?.avgTokensPerPR ?? 0).toLocaleString() },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-border-hairline bg-bg-surface p-5"
          >
            <p className="text-xs font-mono uppercase tracking-wide text-text-tertiary">
              {card.label}
            </p>
            <p className="text-2xl font-semibold mt-1 tabular-nums">
              {loading ? "…" : card.value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleAdd}
          className="rounded-xl border border-border-hairline bg-bg-surface p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-brand" />
            <h2 className="text-sm font-medium">Add API key</h2>
          </div>

          <div className="flex gap-2">
            {PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setProvider(p.id)}
                className={`flex-1 rounded-lg py-2 text-xs font-mono border transition-colors cursor-pointer ${
                  provider === p.id
                    ? "border-brand bg-brand/15 text-text-primary"
                    : "border-border-hairline bg-bg-raised text-text-secondary hover:text-text-primary"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            <input
              type="text"
              placeholder="Label (e.g. Work OpenRouter)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-border-hairline bg-bg-raised px-3 py-2 text-sm focus:outline-none focus:border-brand"
            />
            <input
              type="text"
              placeholder={
                provider === "openrouter"
                  ? "Model slug (required, e.g. openai/gpt-4o-mini)"
                  : "Model override (optional, default claude-haiku-4-5)"
              }
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-lg border border-border-hairline bg-bg-raised px-3 py-2 text-sm font-mono focus:outline-none focus:border-brand"
            />
            <input
              type="password"
              placeholder={activeProvider.placeholder}
              value={keyValue}
              onChange={(e) => setKeyValue(e.target.value)}
              className="w-full rounded-lg border border-border-hairline bg-bg-raised px-3 py-2 text-sm font-mono focus:outline-none focus:border-brand"
            />
          </div>

          {formError && <p className="text-xs text-red-400">{formError}</p>}

          <button
            type="submit"
            disabled={saving || !name.trim() || !keyValue.trim()}
            className="w-full rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-white text-sm font-medium py-2 transition-colors cursor-pointer"
          >
            {saving ? "Encrypting & saving…" : "Save key"}
          </button>
        </form>

        <div className="rounded-xl border border-border-hairline bg-bg-surface p-5 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-brand" />
            <h2 className="text-sm font-medium">Saved keys ({keys.length})</h2>
          </div>

          {keys.length === 0 ? (
            <p className="text-sm text-text-tertiary py-8 text-center">
              No personal API keys yet. You are using the free platform quota.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {keys.map((k, idx) => (
                <li
                  key={k.id}
                  className="rounded-lg border border-border-hairline bg-bg-raised p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium truncate">{k.name}</span>
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-bg-surface border border-border-hairline text-text-secondary">
                        {k.provider}
                      </span>
                      {idx === 0 && (
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-400">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-text-tertiary mt-1 truncate">
                      {k.maskedKey}
                      {k.model ? ` · ${k.model}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(k.id)}
                    disabled={deletingId === k.id}
                    className="p-2 rounded-lg text-text-tertiary hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer disabled:opacity-50"
                    title="Delete key"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-border-hairline bg-bg-surface p-6">
        <div className="mb-6">
          <h2 className="text-sm font-medium">Daily token usage</h2>
          <p className="text-xs text-text-tertiary mt-0.5">
            {usage?.totalReviewsThisMonth ?? 0} review{usage?.totalReviewsThisMonth === 1 ? "" : "s"} this month
          </p>
        </div>

        {loading ? (
          <div className="h-64 rounded-lg bg-bg-raised animate-pulse" />
        ) : !usage?.usageOverTime.length ? (
          <p className="text-sm text-text-secondary py-10 text-center">
            No token usage recorded yet this month.
          </p>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={usage.usageOverTime}>
                <CartesianGrid stroke="#232732" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: "#687086", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "#687086", fontSize: 11 }} axisLine={false} tickLine={false} width={56} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#181b22",
                    border: "1px solid #232732",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Area type="monotone" dataKey="tokens" stroke="#6366f1" fill="#6366f1" fillOpacity={0.2} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
