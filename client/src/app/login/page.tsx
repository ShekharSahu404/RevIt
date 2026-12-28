"use client";

import { signIn } from "next-auth/react";
import { Code2, Github } from "lucide-react";

export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-bg-base px-4">
      <div className="w-full max-w-sm rounded-2xl border border-border-hairline bg-bg-surface p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand/15 text-brand border border-brand/25">
            <Code2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-mono text-lg font-semibold tracking-tight">RevIt</h1>
            <p className="text-xs text-text-tertiary">AI Code Reviewer</p>
          </div>
        </div>

        <div className="space-y-2">
          <h2 className="text-base font-medium">Sign in to your dashboard</h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            Connect with GitHub to inspect your PR reviews, issue hotspots, and token usage.
          </p>
        </div>

        <button
          type="button"
          onClick={() => signIn("github", { callbackUrl: "/" })}
          className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white font-medium text-sm py-2.5 px-4 transition-colors cursor-pointer"
        >
          <Github className="h-4 w-4" />
          Continue with GitHub
        </button>
      </div>
    </div>
  );
}
