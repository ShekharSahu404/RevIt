import type { Request, Response } from "express";
import { db } from "../../lib/prisma.js";
import { getUserId } from "../middleware/requireAuth.js";

export async function getAllRepos(req: Request, res: Response): Promise<void> {
    const userId = getUserId(req);
    if (!userId) {
        res.status(401).json({ error: "unauthorized" });
        return;
    }

    try {
        const repos = await db.repository.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
            include: { _count: { select: { reviews: true } } },
        });
        res.json(repos);
    } catch (err) {
        console.error("getAllRepos failed:", err);
        res.status(500).json({ error: "failed to load repositories" });
    }
}

export async function getRepoPRs(
    req: Request<{ repoId: string }>,
    res: Response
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

        const prs = await db.pRReview.findMany({
            where: { repositoryId: repoId },
            orderBy: { createdAt: "desc" },
            select: {
                id: true,
                prNumber: true,
                prTitle: true,
                prAuthor: true,
                commitSHA: true,
                summary: true,
                score: true,
                createdAt: true,
                _count: { select: { issues: true } },
            },
        });

        res.json(prs);
    } catch (err) {
        console.error("getRepoPRs failed:", err);
        res.status(500).json({ error: "failed to load pull requests" });
    }
}

export async function getPRDetail(
    req: Request<{ repoId: string; prNumber: string }>,
    res: Response
): Promise<void> {
    const userId = getUserId(req);
    if (!userId) {
        res.status(401).json({ error: "unauthorized" });
        return;
    }

    const { repoId, prNumber } = req.params;
    const parsedPrNumber = Number(prNumber);

    if (!Number.isInteger(parsedPrNumber) || parsedPrNumber <= 0) {
        res.status(400).json({ error: "invalid prNumber" });
        return;
    }

    try {
        const repo = await db.repository.findFirst({ where: { id: repoId, userId } });
        if (!repo) {
            res.status(404).json({ error: "repository not found" });
            return;
        }

        const review = await db.pRReview.findFirst({
            where: { repositoryId: repoId, prNumber: parsedPrNumber },
            orderBy: { createdAt: "desc" },
            include: {
                repository: { select: { id: true, owner: true, name: true } },
                issues: { orderBy: { createdAt: "asc" } },
            },
        });

        if (!review) {
            res.status(404).json({ error: "review not found" });
            return;
        }

        res.json(review);
    } catch (err) {
        console.error("getPRDetail failed:", err);
        res.status(500).json({ error: "failed to load review" });
    }
}

export async function getRepoCodeGraph(
    req: Request<{ repoId: string }>,
    res: Response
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

        const issues = await db.issue.findMany({
            where: { review: { repositoryId: repoId } },
            select: { file: true, severity: true, category: true },
            take: 500,
        });

        type FileStats = {
            count: number;
            high: number;
            medium: number;
            low: number;
            categories: Set<string>;
        };
        const fileMap = new Map<string, FileStats>();

        for (const issue of issues) {
            const entry = fileMap.get(issue.file) ?? {
                count: 0,
                high: 0,
                medium: 0,
                low: 0,
                categories: new Set<string>(),
            };
            entry.count += 1;
            if (issue.severity === "high") entry.high += 1;
            else if (issue.severity === "medium") entry.medium += 1;
            else entry.low += 1;
            entry.categories.add(issue.category);
            fileMap.set(issue.file, entry);
        }

        const rootId = "__repo_root__";
        const nodes = [
            {
                id: rootId,
                label: `${repo.owner}/${repo.name}`,
                type: "repo" as const,
                issueCount: issues.length,
                severity: "none" as const,
            },
            ...Array.from(fileMap.entries()).map(([file, stats]) => ({
                id: file,
                label: file.split("/").pop() ?? file,
                fullPath: file,
                type: "file" as const,
                issueCount: stats.count,
                severity: (stats.high > 0 ? "high" : stats.medium > 0 ? "medium" : "low") as
                    | "high"
                    | "medium"
                    | "low",
                categories: Array.from(stats.categories),
            })),
        ];

        const edges = Array.from(fileMap.keys()).map((file) => ({
            id: `${rootId}->${file}`,
            source: rootId,
            target: file,
        }));

        res.json({ nodes, edges });
    } catch (err) {
        console.error("getRepoCodeGraph failed:", err);
        res.status(500).json({ error: "failed to load code graph" });
    }
}
