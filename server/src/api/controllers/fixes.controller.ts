import type { Request, Response } from "express";
import { db } from "../../lib/prisma.js";
import { getUserId } from "../middleware/requireAuth.js";
import { applyDeploymentFix } from "../../services/deployment.service.js";
import { applyIssueFix } from "../../services/issueFix.service.js";

export async function getRepoDeployments(
    req: Request<{ repoId: string }>,
    res: Response,
): Promise<void> {
    const userId = getUserId(req);
    if (!userId) {
        res.status(401).json({ error: "unauthorized" });
        return;
    }

    const { repoId } = req.params;

    try {
        const repo = await db.repository.findFirst({ where: { id: repoId, userId } });
        if (!repo) {
            res.status(404).json({ error: "repository not found" });
            return;
        }

        const deployments = await db.deployment.findMany({
            where: { repositoryId: repoId },
            orderBy: { createdAt: "desc" },
            include: { fixes: { orderBy: { createdAt: "desc" } } },
        });

        res.json(deployments);
    } catch (err) {
        console.error("getRepoDeployments failed:", err);
        res.status(500).json({ error: "failed to load deployments" });
    }
}

export async function fixDeploymentHandler(
    req: Request<{ id: string }>,
    res: Response,
): Promise<void> {
    const userId = getUserId(req);
    if (!userId) {
        res.status(401).json({ error: "unauthorized" });
        return;
    }

    const { id } = req.params;

    try {
        const result = await applyDeploymentFix(id, userId);
        res.json(result);
    } catch (err) {
        const message = err instanceof Error ? err.message : "failed to apply deployment fix";
        const status = message === "forbidden" ? 403 : message.includes("not found") ? 404 : 400;
        res.status(status).json({ error: message });
    }
}

export async function applyIssueFixHandler(
    req: Request<{ issueId: string }>,
    res: Response,
): Promise<void> {
    const userId = getUserId(req);
    if (!userId) {
        res.status(401).json({ error: "unauthorized" });
        return;
    }

    const { issueId } = req.params;

    try {
        const result = await applyIssueFix(issueId, userId);
        res.json(result);
    } catch (err) {
        const message = err instanceof Error ? err.message : "failed to apply issue fix";
        const status = message === "forbidden" ? 403 : message.includes("not found") ? 404 : 400;
        res.status(status).json({ error: message });
    }
}
