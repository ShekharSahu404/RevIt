import type { Request, Response } from "express";
import { db } from "../../lib/prisma.js";
import { encrypt, maskApiKey } from "../../lib/encryption.js";
import { PLATFORM_FREE_REVIEWS } from "../../lib/apiKey.service.js";
import { getUserId } from "../middleware/requireAuth.js";

const KEY_FORMAT_PREFIX: Record<"anthropic" | "openrouter", string> = {
    anthropic: "sk-ant-",
    openrouter: "sk-or-",
};

function startOfMonth(): Date {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
}

export async function getAIUsage(req: Request, res: Response): Promise<void> {
    const userId = getUserId(req);
    if (!userId) {
        res.status(401).json({ error: "unauthorized" });
        return;
    }

    const monthStart = startOfMonth();

    try {
        const [keys, monthlyAgg, totalReviewsThisMonth, dailyRows, user] = await Promise.all([
            db.userApiKey.findMany({
                where: { userId },
                orderBy: { createdAt: "desc" },
                select: {
                    id: true,
                    name: true,
                    provider: true,
                    model: true,
                    maskedKey: true,
                    createdAt: true,
                },
            }),
            db.tokenUsage.aggregate({
                where: { userId, createdAt: { gte: monthStart } },
                _sum: { inputTokens: true, outputTokens: true, totalTokens: true },
            }),
            db.tokenUsage.count({
                where: { userId, reviewId: { not: null }, createdAt: { gte: monthStart } },
            }),
            db.tokenUsage.findMany({
                where: { userId, createdAt: { gte: monthStart } },
                select: { totalTokens: true, createdAt: true },
                orderBy: { createdAt: "asc" },
            }),
            db.user.findUnique({
                where: { id: userId },
                select: { platformReviewsUsed: true },
            }),
        ]);

        const totalTokensThisMonth = monthlyAgg._sum.totalTokens ?? 0;
        const avgTokensPerPR =
            totalReviewsThisMonth > 0
                ? Math.round(totalTokensThisMonth / totalReviewsThisMonth)
                : 0;

        const byDay = new Map<string, number>();
        for (const row of dailyRows) {
            const date = row.createdAt.toISOString().slice(0, 10);
            byDay.set(date, (byDay.get(date) ?? 0) + row.totalTokens);
        }

        const usageOverTime = Array.from(byDay.entries()).map(([date, tokens]) => ({
            date,
            tokens,
        }));

        const platformReviewsUsed = user?.platformReviewsUsed ?? 0;
        const platformReviewsRemaining = Math.max(0, PLATFORM_FREE_REVIEWS - platformReviewsUsed);

        res.json({
            keys,
            usage: {
                totalTokensThisMonth,
                inputTokensThisMonth: monthlyAgg._sum.inputTokens ?? 0,
                outputTokensThisMonth: monthlyAgg._sum.outputTokens ?? 0,
                totalReviewsThisMonth,
                avgTokensPerPR,
                usageOverTime,
                platformReviewsUsed,
                platformReviewsRemaining,
                platformFreeLimit: PLATFORM_FREE_REVIEWS,
            },
        });
    } catch (err) {
        console.error("getAIUsage failed:", err);
        res.status(500).json({ error: "failed to load AI usage" });
    }
}

export async function addApiKey(req: Request, res: Response): Promise<void> {
    const userId = getUserId(req);
    if (!userId) {
        res.status(401).json({ error: "unauthorized" });
        return;
    }

    const { name, key, provider: rawProvider, model: rawModel } = (req.body ?? {}) as {
        name?: string;
        key?: string;
        provider?: string;
        model?: string;
    };

    const trimmedName = name?.trim() ?? "";
    const trimmedKey = key?.trim() ?? "";
    if (!trimmedName || !trimmedKey) {
        res.status(400).json({ error: "name and key are required" });
        return;
    }

    const provider = rawProvider?.trim() || "openrouter";
    if (provider !== "anthropic" && provider !== "openrouter") {
        res.status(400).json({ error: "provider must be 'openrouter' or 'anthropic'" });
        return;
    }

    const expectedPrefix = KEY_FORMAT_PREFIX[provider];
    if (!trimmedKey.startsWith(expectedPrefix)) {
        res.status(400).json({
            error: `invalid ${provider} API key format (expected prefix '${expectedPrefix}')`,
        });
        return;
    }

    const model = rawModel?.trim() || null;
    if (provider === "openrouter" && !model) {
        res.status(400).json({ error: "model is required for OpenRouter keys" });
        return;
    }

    try {
        const saved = await db.userApiKey.create({
            data: {
                userId,
                name: trimmedName,
                provider,
                model,
                encryptedKey: encrypt(trimmedKey),
                maskedKey: maskApiKey(trimmedKey),
            },
            select: {
                id: true,
                name: true,
                provider: true,
                model: true,
                maskedKey: true,
                createdAt: true,
            },
        });

        res.status(201).json(saved);
    } catch (err) {
        console.error("addApiKey failed:", err);
        const message =
            err instanceof Error && err.message.includes("ENCRYPTION_SECRET")
                ? "server encryption secret is not configured"
                : "failed to save API key";
        res.status(500).json({ error: message });
    }
}

export async function deleteApiKey(
    req: Request<{ id: string }>,
    res: Response
): Promise<void> {
    const userId = getUserId(req);
    if (!userId) {
        res.status(401).json({ error: "unauthorized" });
        return;
    }

    const { id } = req.params;
    if (!id) {
        res.status(400).json({ error: "key id required" });
        return;
    }

    try {
        const existing = await db.userApiKey.findFirst({ where: { id, userId } });
        if (!existing) {
            res.status(404).json({ error: "key not found" });
            return;
        }

        await db.userApiKey.delete({ where: { id } });
        res.status(204).send();
    } catch (err) {
        console.error("deleteApiKey failed:", err);
        res.status(500).json({ error: "failed to delete API key" });
    }
}
