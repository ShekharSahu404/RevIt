import { db } from "../lib/prisma.js";
import { getOctokit } from "../github/client.js";
import { fetchFailedWorkflowLogs } from "../github/logs.js";
import { analyzeDeploymentLogs, generateFileFix } from "../ai/deployment.js";
import { getPlatformFallbackKey, resolveReviewApiKey } from "../lib/apiKey.service.js";
import type { AIKeyConfig } from "../ai/provider/index.js";

export type DeploymentJobData = {
    provider: string;
    owner: string;
    repo: string;
    prNumber?: number | null;
    branch?: string | null;
    deploymentId: string;
    runId?: number | null;
    installationId?: number | null;
};

async function resolveKeyForRepo(userId: string | null): Promise<AIKeyConfig | null> {
    if (userId) {
        const resolved = await resolveReviewApiKey(userId);
        if (resolved) {
            return { provider: resolved.provider, apiKey: resolved.apiKey, model: resolved.model };
        }
    }
    return getPlatformFallbackKey();
}

export async function runDeploymentAnalysis(data: DeploymentJobData): Promise<void> {
    const { provider, owner, repo, prNumber, branch, deploymentId, runId, installationId } = data;

    const repository = await db.repository.findUnique({
        where: { owner_name: { owner, name: repo } },
        select: { id: true, userId: true },
    });

    if (!repository) {
        console.log(`Repository ${owner}/${repo} not found in DB — skipping deployment analysis`);
        return;
    }

    const key = await resolveKeyForRepo(repository.userId);
    if (!key) {
        console.error(`No AI key available to analyze deployment failure for ${owner}/${repo}`);
        return;
    }

    let logs = "";
    if (provider === "github_actions" && typeof runId === "number" && typeof installationId === "number") {
        logs = await fetchFailedWorkflowLogs(installationId, owner, repo, runId);
    }

    const analysis = logs ? await analyzeDeploymentLogs(logs, provider, key) : null;

    await db.deployment.create({
        data: {
            repositoryId: repository.id,
            provider,
            status: "failed",
            deploymentId,
            prNumber: prNumber ?? null,
            branch: branch ?? null,
            cause: analysis?.cause ?? "Workflow run failed (could not parse AI root cause)",
            file: analysis?.file ?? null,
            line: analysis?.line ?? null,
            fix: analysis?.fix ?? null,
            rawLogs: logs || null,
        },
    });

    console.log(`Saved deployment failure analysis for ${owner}/${repo} (run ${deploymentId})`);
}

export async function applyDeploymentFix(deploymentDbId: string, requestUserId: string) {
    const deployment = await db.deployment.findUnique({
        where: { id: deploymentDbId },
        include: { repository: true },
    });

    if (!deployment || !deployment.cause || !deployment.fix) {
        throw new Error("deployment not found or has no suggested fix");
    }

    if (deployment.repository.userId && deployment.repository.userId !== requestUserId) {
        throw new Error("forbidden");
    }

    if (typeof deployment.repository.installationId !== "number") {
        throw new Error("GitHub App is not installed on this repository");
    }

    const key = await resolveKeyForRepo(requestUserId);
    if (!key) {
        throw new Error("no AI API key configured");
    }

    const octokit = await getOctokit(deployment.repository.installationId);
    const savedFix = await db.deploymentFix.create({
        data: { deploymentId: deploymentDbId, status: "pending" },
    });

    try {
        const branch = deployment.branch || "main";
        const owner = deployment.repository.owner;
        const repo = deployment.repository.name;

        const targetFiles: string[] = [];
        if (deployment.file) {
            targetFiles.push(deployment.file);
        } else {
            const branchRef = await octokit.rest.repos.getBranch({ owner, repo, branch });
            const tree = await octokit.rest.git.getTree({
                owner,
                repo,
                tree_sha: branchRef.data.commit.sha,
                recursive: "1",
            });
            const exts = [".ts", ".tsx", ".js", ".jsx", ".py", ".go", ".json", ".yml", ".yaml"];
            for (const f of tree.data.tree ?? []) {
                if (
                    f.type === "blob" &&
                    f.path &&
                    !f.path.includes("node_modules/") &&
                    !f.path.includes("package-lock.json") &&
                    exts.some((ext) => f.path!.endsWith(ext))
                ) {
                    targetFiles.push(f.path);
                }
                if (targetFiles.length >= 5) break;
            }
        }

        let commitSha: string | null = null;
        let totalDiff = "";

        for (const filePath of targetFiles) {
            const fileRes = await octokit.rest.repos.getContent({ owner, repo, path: filePath, ref: branch });
            if (
                Array.isArray(fileRes.data) ||
                fileRes.data.type !== "file" ||
                !("content" in fileRes.data)
            ) {
                continue;
            }

            const currentContent = Buffer.from(fileRes.data.content, "base64").toString("utf-8");
            const result = await generateFileFix(
                currentContent,
                deployment.cause,
                deployment.fix,
                filePath,
                key,
            );
            if (!result?.fixedContent || result.fixedContent === currentContent) continue;

            const updateRes = await octokit.rest.repos.createOrUpdateFileContents({
                owner,
                repo,
                path: filePath,
                message: `fix: resolve CI failure — ${deployment.cause.slice(0, 60)}`,
                content: Buffer.from(result.fixedContent, "utf-8").toString("base64"),
                sha: fileRes.data.sha,
                branch,
            });

            commitSha = updateRes.data.commit.sha ?? null;
            totalDiff += `\n--- ${filePath} ---\n${result.explanation}\n`;
        }

        await db.deploymentFix.update({
            where: { id: savedFix.id },
            data: {
                status: commitSha ? "applied" : "failed",
                commitSha,
                diff: totalDiff.trim() || null,
            },
        });

        return { commitSha, diff: totalDiff.trim() || null };
    } catch (err) {
        await db.deploymentFix.update({
            where: { id: savedFix.id },
            data: { status: "failed" },
        });
        throw err;
    }
}
