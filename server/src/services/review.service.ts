import { getOctokit } from "../github/client.js";
import { getDifferenceData, getReviewRules } from "../github/pr.js";
import { formatReviewComment, type ParsedReview } from "../github/comment.js";
import { db } from "../lib/prisma.js";
import {
    createTokenAccumulator,
    getAIReview,
    parseAIResponse,
    reviewPrompt,
    type AIKeyConfig,
} from "../ai/review.js";

export type PRReviewJobData = {
    owner: string;
    repo: string;
    prNumber: number;
    installationId?: number | null;
    prTitle?: string | null;
    prAuthor?: string | null;
    commitSHA?: string | null;
};

export async function runPRReview(data: PRReviewJobData): Promise<void> {
    const { owner, repo, prNumber, installationId, prTitle, prAuthor, commitSHA } = data;
    const apiKey = process.env.OPEN_ROUTER;
    const model = process.env.OPENROUTER_MODEL;

    if (!apiKey || !model) {
        console.error("Missing OPEN_ROUTER or OPENROUTER_MODEL in environment");
        return;
    }

    if (typeof installationId !== "number") {
        console.error(`Missing installationId for ${owner}/${repo}#${prNumber} — skipping review`);
        return;
    }

    const key: AIKeyConfig = { provider: "openrouter", apiKey, model };
    const usage = createTokenAccumulator();
    const octokit = await getOctokit(installationId);

    const [diff, rules] = await Promise.all([
        getDifferenceData(octokit, owner, repo, prNumber),
        getReviewRules(octokit, owner, repo),
    ]);
    if (!diff.trim()) {
        console.log(`Empty diff for ${owner}/${repo}#${prNumber} — skipping review`);
        return;
    }

    const prompt = reviewPrompt(diff, rules);
    const rawResponse = await getAIReview(prompt, key, usage);
    const parsed = parseAIResponse(rawResponse) as ParsedReview | null;

    if (!parsed) {
        console.error(`Failed to parse AI review for ${owner}/${repo}#${prNumber}`);
        return;
    }

    const body = formatReviewComment(parsed);
    await octokit.issues.createComment({
        owner,
        repo,
        issue_number: prNumber,
        body,
    });

    const totalTokens = usage.inputTokens + usage.outputTokens;
    console.log(`Posted review comment on ${owner}/${repo}#${prNumber} (${totalTokens} tokens)`);

    try {
        const repository = await db.repository.upsert({
            where: { owner_name: { owner, name: repo } },
            update: installationId != null ? { installationId } : {},
            create: {
                owner,
                name: repo,
                installationId: installationId ?? null,
            },
        });

        const rawIssues = Array.isArray(parsed.issues) ? parsed.issues : [];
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
            await db.issue.createMany({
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
        }

        await db.tokenUsage.create({
            data: {
                reviewId: savedReview.id,
                inputTokens: usage.inputTokens,
                outputTokens: usage.outputTokens,
                totalTokens,
                source: "platform",
            },
        });

        console.log(
            `Saved review ${savedReview.id} (${rawIssues.length} issues, ${totalTokens} tokens)`,
        );
    } catch (err) {
        console.error(`Failed to persist review for ${owner}/${repo}#${prNumber}:`, err);
    }
}
