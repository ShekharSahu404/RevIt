import type { Request, Response } from "express";
import { db } from "../../lib/prisma.js";
import { extractBearerToken, fetchGitHubUser } from "../middleware/requireAuth.js";

export async function getMe(req: Request, res: Response): Promise<void> {
    const token = extractBearerToken(req);
    if (!token) {
        res.status(401).json({ error: "missing authorization header" });
        return;
    }

    try {
        const githubUser = await fetchGitHubUser(token);
        if (!githubUser) {
            res.status(401).json({ error: "invalid token" });
            return;
        }

        const user = await db.user.upsert({
            where: { githubId: githubUser.id },
            update: {
                githubUsername: githubUser.login,
                githubAvatar: githubUser.avatar_url ?? null,
                ...(githubUser.email ? { email: githubUser.email } : {}),
            },
            create: {
                githubId: githubUser.id,
                githubUsername: githubUser.login,
                githubAvatar: githubUser.avatar_url ?? null,
                email: githubUser.email ?? null,
                plan: "free",
            },
        });

        // Claim any pre-auth repositories matching this user's GitHub username.
        await db.repository.updateMany({
            where: {
                userId: null,
                owner: { equals: githubUser.login, mode: "insensitive" },
            },
            data: { userId: user.id },
        });

        res.json(user);
    } catch (err) {
        console.error("getMe failed:", err);
        res.status(500).json({ error: "failed to load user" });
    }
}
