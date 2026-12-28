import type { Request, Response } from "express";
import { db } from "../../lib/prisma.js";
import { getCacheRedisConnection } from "../../lib/redis.client.js";
import { getUserId } from "../middleware/requireAuth.js";

const DASHBOARD_CACHE_TTL_SECONDS = 60;

export async function getDashboard(req: Request, res: Response): Promise<void> {
    const userId = getUserId(req);
    if (!userId) {
        res.status(401).json({ error: "unauthorized" });
        return;
    }

    const cacheKey = `dashboardData:${userId}`;

    try {
        try {
            const redis = await getCacheRedisConnection();
            const cached = await redis.get(cacheKey);
            if (cached) {
                res.json(JSON.parse(cached));
                return;
            }
        } catch (err) {
            console.warn("Dashboard cache read skipped:", err instanceof Error ? err.message : err);
        }

        const userRepos = await db.repository.findMany({
            where: { userId },
            select: { id: true },
        });
        const repoIds = userRepos.map((r) => r.id);

        const [totalReviews, totalIssues, recentPRs, activeRepos, issues] =
            await Promise.all([
                db.pRReview.count({ where: { repositoryId: { in: repoIds } } }),
                db.issue.count({ where: { review: { repositoryId: { in: repoIds } } } }),
                db.pRReview.findMany({
                    where: { repositoryId: { in: repoIds } },
                    orderBy: { createdAt: "desc" },
                    take: 10,
                    include: {
                        repository: { select: { id: true, owner: true, name: true } },
                        _count: { select: { issues: true } },
                    },
                }),
                db.repository.findMany({
                    where: { userId },
                    orderBy: { createdAt: "desc" },
                    include: { _count: { select: { reviews: true } } },
                }),
                db.issue.findMany({
                    where: { review: { repositoryId: { in: repoIds } } },
                    select: { problem: true },
                    take: 1000,
                }),
            ]);

        const freq = new Map<string, number>();
        for (const issue of issues) {
            const key = issue.problem || "unknown";
            freq.set(key, (freq.get(key) ?? 0) + 1);
        }

        const commonIssues = Array.from(freq.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
            .map(([problem, count]) => ({ problem, count }));

        const payload = {
            stats: { totalRepos: repoIds.length, totalReviews, totalIssues },
            recentPRs,
            activeRepos,
            commonIssues,
        };

        try {
            const redis = await getCacheRedisConnection();
            await redis.setEx(cacheKey, DASHBOARD_CACHE_TTL_SECONDS, JSON.stringify(payload));
        } catch (err) {
            console.warn("Dashboard cache write skipped:", err instanceof Error ? err.message : err);
        }

        res.json(payload);
    } catch (err) {
        console.error("getDashboard failed:", err);
        res.status(500).json({ error: "failed to load dashboard" });
    }
}
