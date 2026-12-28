import { getOctokit } from "../github/client.js";
import { getDifferenceData, getReviewRules } from "../github/pr.js";
import { formatReviewComment, type ParsedReview, type ReviewIssue } from "../github/comment.js";
import { db } from "../lib/prisma.js";
import { getCacheRedisConnection } from "../lib/redis.client.js";
import {
    PLATFORM_FREE_REVIEWS,
    getPlatformFallbackKey,
    incrementPlatformReviewCount,
    resolveReviewApiKey,
    type ResolvedApiKey,
} from "../lib/apiKey.service.js";
import {
    createTokenAccumulator,
    filterDiff,
    generateRelevantSearchQuery,
    getAIReview,
    getCodeDiff,
    getReviewType,
    parseAIResponse,
    reviewPrompt,
    type AIKeyConfig,
} from "../ai/review.js";
import {
    isRAGConfigured,
    retrieveContextForDiff,
    toIndexName,
    type RelevantCodeMatch,
} from "./rag.service.js";

export type PRReviewJobData = {
    owner: string;
    repo: string;
    prNumber: number;
    installationId?: number | null;
    userId?: string | null;
    prTitle?: string | null;
    prAuthor?: string | null;
    commitSHA?: string | null;
};

function formatQuotaExceededComment(): string {
    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3002";
    return [
        "## Code Review Unavailable",
        "",
        `You've used all **${PLATFORM_FREE_REVIEWS} free platform reviews**. Add your own OpenRouter or Anthropic API key in the [RevIt dashboard](${frontendUrl}/ai-usage) to keep reviewing PRs.`,
    ].join("\n");
}

async function resolveOwnerUserId(
    owner: string,
    repo: string,
    jobUserId?: string | null,
): Promise<string | null> {
    if (jobUserId) return jobUserId;
    const existing = await db.repository.findUnique({
        where: { owner_name: { owner, name: repo } },
        select: { userId: true },
    });
    return existing?.userId ?? null;
}

export async function runPRReview(data: PRReviewJobData): Promise<void> {
    const { owner, repo, prNumber, installationId, prTitle, prAuthor, commitSHA } = data;

    if (typeof installationId !== "number") {
        console.error(`Missing installationId for ${owner}/${repo}#${prNumber} — skipping review`);
        return;
    }

    const octokit = await getOctokit(installationId);
    const resolvedUserId = await resolveOwnerUserId(owner, repo, data.userId);

    let resolvedKey: ResolvedApiKey | null = null;
    if (resolvedUserId) {
        resolvedKey = await resolveReviewApiKey(resolvedUserId);
        if (!resolvedKey) {
            console.log(`User ${resolvedUserId} exhausted free quota with no BYOK key`);
            await octokit.issues.createComment({
                owner,
                repo,
                issue_number: prNumber,
                body: formatQuotaExceededComment(),
            });
            return;
        }
    } else {
        const fallback = getPlatformFallbackKey();
        if (!fallback) {
            console.error("Missing platform AI key configuration in environment");
            return;
        }
        resolvedKey = { ...fallback, source: "platform" };
    }

    const { source, ...key }: { source: "user_key" | "platform" } & AIKeyConfig = resolvedKey;
    const usage = createTokenAccumulator();

    const [diff, rules] = await Promise.all([
        getDifferenceData(octokit, owner, repo, prNumber),
        getReviewRules(octokit, owner, repo),
    ]);
    const { filteredDiff, skippedFiles } = filterDiff(diff);
    if (skippedFiles.length > 0) {
        console.log(`Skipped ${skippedFiles.length} generated/lock file(s): ${skippedFiles.join(", ")}`);
    }
    if (!filteredDiff.trim()) {
        console.log(`Only generated/lock files changed in ${owner}/${repo}#${prNumber} — skipping review`);
        return;
    }

    let relevantCode: RelevantCodeMatch[] | undefined;
    if (isRAGConfigured()) {
        try {
            const reviewType = await getReviewType(filteredDiff, key, usage);
            if (reviewType === "feature") {
                const processedDiff = await getCodeDiff(filteredDiff);
                const searchQuery = await generateRelevantSearchQuery(processedDiff, key, usage);
                relevantCode = await retrieveContextForDiff({
                    diff: filteredDiff,
                    semanticQuery: searchQuery,
                    indexName: toIndexName(owner, repo),
                    topK: 8,
                });
                console.log(
                    `RAG context for ${owner}/${repo}#${prNumber}: ${relevantCode.length} chunk(s)`,
                );
            }
        } catch (err) {
            console.warn(
                `RAG lookup skipped for ${owner}/${repo}#${prNumber}:`,
                err instanceof Error ? err.message : err,
            );
        }
    }

    const prompt = reviewPrompt(filteredDiff, rules, relevantCode);
    const rawResponse = await getAIReview(prompt, key, usage);
    const parsed = parseAIResponse(rawResponse) as ParsedReview | null;

    if (!parsed) {
        console.error(`Failed to parse AI review for ${owner}/${repo}#${prNumber}`);
        return;
    }

    const rawIssues = Array.isArray(parsed.issues) ? parsed.issues : [];
    const totalTokens = usage.inputTokens + usage.outputTokens;
    let commentIssues: ReviewIssue[] = rawIssues;
    let linkContext: { repositoryId: string; prNumber: number; usedCodebaseContext: boolean } | undefined;

    try {
        const repository = await db.repository.upsert({
            where: { owner_name: { owner, name: repo } },
            update: {
                ...(installationId != null ? { installationId } : {}),
                ...(resolvedUserId ? { userId: resolvedUserId } : {}),
            },
            create: {
                owner,
                name: repo,
                installationId: installationId ?? null,
                userId: resolvedUserId,
            },
        });

        const savedReview = await db.pRReview.create({
            data: {
                prNumber,
                prTitle: prTitle ?? null,
                prAuthor: prAuthor ?? null,
                commitSHA: commitSHA ?? null,
                summary: parsed.summary ?? null,
                score: typeof parsed.score === "number" ? parsed.score : null,
                repositoryId: repository.id,
            },
        });

        if (rawIssues.length > 0) {
            const savedIssues = await db.issue.createManyAndReturn({
                data: rawIssues.map((issue) => ({
                    reviewId: savedReview.id,
                    file: String(issue.file ?? "unknown"),
                    line: typeof issue.line === "number" ? issue.line : 0,
                    category: String(issue.category ?? "quality"),
                    severity: String(issue.severity ?? "low"),
                    problem: String(issue.problem ?? ""),
                    fix: String(issue.fix ?? ""),
                })),
            });

            commentIssues = savedIssues.map((saved) => ({
                id: saved.id,
                file: saved.file,
                line: saved.line,
                category: saved.category,
                severity: saved.severity,
                problem: saved.problem,
                fix: saved.fix,
            }));
        }

        linkContext = {
            repositoryId: repository.id,
            prNumber,
            usedCodebaseContext: Boolean(relevantCode && relevantCode.length > 0),
        };

        await db.tokenUsage.create({
            data: {
                userId: repository.userId ?? resolvedUserId,
                reviewId: savedReview.id,
                inputTokens: usage.inputTokens,
                outputTokens: usage.outputTokens,
                totalTokens,
                source,
            },
        });

        if (source === "platform" && resolvedUserId) {
            await incrementPlatformReviewCount(resolvedUserId);
        }

        console.log(
            `Saved review ${savedReview.id} (${rawIssues.length} issues, ${totalTokens} tokens, ${source})`,
        );

        try {
            const redis = await getCacheRedisConnection();
            await redis.del("dashboardData");
            if (resolvedUserId) {
                await redis.del(`dashboardData:${resolvedUserId}`);
            }
        } catch {
            // Cache invalidation is best-effort.
        }
    } catch (err) {
        console.error(`Failed to persist review for ${owner}/${repo}#${prNumber}:`, err);
    }

    const body = formatReviewComment({ ...parsed, issues: commentIssues }, linkContext);
    await octokit.issues.createComment({
        owner,
        repo,
        issue_number: prNumber,
        body,
    });

    console.log(
        `Posted review comment on ${owner}/${repo}#${prNumber} (${totalTokens} tokens, ${source}:${key.provider})`,
    );
}
