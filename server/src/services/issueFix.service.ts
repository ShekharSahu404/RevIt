import { db } from "../lib/prisma.js";
import { getOctokit } from "../github/client.js";
import { generateFileFix } from "../ai/deployment.js";
import { getPlatformFallbackKey, resolveReviewApiKey } from "../lib/apiKey.service.js";
import type { AIKeyConfig } from "../ai/provider/index.js";

export type ApplyIssueFixResult = {
    commitSha: string | null;
    explanation?: string | null;
    alreadyApplied?: boolean;
};

async function resolveKey(userId: string): Promise<AIKeyConfig | null> {
    const resolved = await resolveReviewApiKey(userId);
    if (resolved) {
        return { provider: resolved.provider, apiKey: resolved.apiKey, model: resolved.model };
    }
    return getPlatformFallbackKey();
}

export async function applyIssueFix(
    issueId: string,
    requestUserId: string,
): Promise<ApplyIssueFixResult> {
    const issue = await db.issue.findUnique({
        where: { id: issueId },
        include: { review: { include: { repository: true } } },
    });

    if (!issue) {
        throw new Error("issue not found");
    }

    const { review } = issue;
    const { repository } = review;

    if (repository.userId && repository.userId !== requestUserId) {
        throw new Error("forbidden");
    }

    if (issue.status === "applied" && issue.appliedCommitSha) {
        return { commitSha: issue.appliedCommitSha, alreadyApplied: true };
    }

    if (!issue.fix) {
        throw new Error("issue has no suggested fix to apply");
    }

    if (typeof repository.installationId !== "number") {
        throw new Error("GitHub App is not installed on this repository");
    }

    const key = await resolveKey(requestUserId);
    if (!key) {
        throw new Error("no AI API key configured");
    }

    const octokit = await getOctokit(repository.installationId);

    try {
        const pr = await octokit.rest.pulls.get({
            owner: repository.owner,
            repo: repository.name,
            pull_number: review.prNumber,
        });

        const branch = pr.data.head.ref;
        const fileRes = await octokit.rest.repos.getContent({
            owner: repository.owner,
            repo: repository.name,
            path: issue.file,
            ref: branch,
        });

        if (
            Array.isArray(fileRes.data) ||
            fileRes.data.type !== "file" ||
            !("content" in fileRes.data)
        ) {
            throw new Error(`could not read file content for ${issue.file}`);
        }

        const currentContent = Buffer.from(fileRes.data.content, "base64").toString("utf-8");
        const result = await generateFileFix(
            currentContent,
            issue.problem,
            issue.fix,
            issue.file,
            key,
        );

        if (!result?.fixedContent || result.fixedContent === currentContent) {
            await db.issue.update({
                where: { id: issueId },
                data: { status: "failed" },
            });
            throw new Error("no changes were generated for this fix");
        }

        const updateRes = await octokit.rest.repos.createOrUpdateFileContents({
            owner: repository.owner,
            repo: repository.name,
            path: issue.file,
            message: `fix: ${issue.problem.slice(0, 60)}`,
            content: Buffer.from(result.fixedContent, "utf-8").toString("base64"),
            sha: fileRes.data.sha,
            branch,
        });

        const commitSha = updateRes.data.commit.sha ?? null;

        await db.issue.update({
            where: { id: issueId },
            data: {
                status: commitSha ? "applied" : "failed",
                appliedCommitSha: commitSha,
            },
        });

        return { commitSha, explanation: result.explanation };
    } catch (err) {
        await db.issue.update({
            where: { id: issueId },
            data: { status: "failed" },
        });
        throw err;
    }
}
