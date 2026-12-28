import { db } from "./prisma.js";
import { decrypt } from "./encryption.js";
import type { AIKeyConfig, LLMProvider } from "../ai/provider/index.js";

export const PLATFORM_FREE_REVIEWS = 5;
export const DEFAULT_CLAUDE_MODEL = process.env.CLAUDE_MODEL?.trim() || "claude-haiku-4-5";

export type ResolvedApiKey = AIKeyConfig & {
    source: "user_key" | "platform";
};

export function getPlatformFallbackKey(): AIKeyConfig | null {
    const openRouterKey = process.env.OPEN_ROUTER;
    const openRouterModel = process.env.OPENROUTER_MODEL;
    if (openRouterKey && openRouterModel) {
        return {
            provider: "openrouter",
            apiKey: openRouterKey,
            model: openRouterModel,
        };
    }

    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (anthropicKey) {
        return {
            provider: "anthropic",
            apiKey: anthropicKey,
            model: DEFAULT_CLAUDE_MODEL,
        };
    }

    return null;
}

export async function getActiveUserApiKey(userId: string): Promise<AIKeyConfig | null> {
    const record = await db.userApiKey.findFirst({
        where: { userId },
        orderBy: { createdAt: "desc" },
    });
    if (!record) return null;

    const provider = (record.provider as LLMProvider) || "openrouter";
    return {
        apiKey: decrypt(record.encryptedKey),
        provider,
        model: record.model || (provider === "anthropic" ? DEFAULT_CLAUDE_MODEL : ""),
    };
}

export async function resolveReviewApiKey(userId: string): Promise<ResolvedApiKey | null> {
    const userKey = await getActiveUserApiKey(userId);
    if (userKey && userKey.model) {
        return { ...userKey, source: "user_key" };
    }

    const user = await db.user.findUnique({
        where: { id: userId },
        select: { platformReviewsUsed: true },
    });
    if (!user || user.platformReviewsUsed >= PLATFORM_FREE_REVIEWS) {
        return null;
    }

    const platformKey = getPlatformFallbackKey();
    if (!platformKey) {
        throw new Error(
            "No platform AI key configured (set OPEN_ROUTER + OPENROUTER_MODEL or ANTHROPIC_API_KEY)",
        );
    }

    return { ...platformKey, source: "platform" };
}

export async function incrementPlatformReviewCount(userId: string): Promise<void> {
    await db.user.update({
        where: { id: userId },
        data: { platformReviewsUsed: { increment: 1 } },
    });
}
