import type { NextFunction, Request, Response } from "express";
import { db } from "../../lib/prisma.js";

export type GitHubUserProfile = {
    id: number;
    login: string;
    avatar_url?: string | null;
    email?: string | null;
};

export type AuthenticatedRequest = Request & {
    userId?: string;
    githubUser?: GitHubUserProfile;
};

export function extractBearerToken(req: Request): string | null {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) return null;
    const token = header.slice(7).trim();
    return token || null;
}

export async function fetchGitHubUser(token: string): Promise<GitHubUserProfile | null> {
    const res = await fetch("https://api.github.com/user", {
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "RevIt-API",
        },
    });

    if (!res.ok) return null;
    return (await res.json()) as GitHubUserProfile;
}

export async function requireAuth(
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> {
    const token = extractBearerToken(req);
    if (!token) {
        res.status(401).json({ error: "unauthorized" });
        return;
    }

    try {
        const githubUser = await fetchGitHubUser(token);
        if (!githubUser) {
            res.status(401).json({ error: "invalid token" });
            return;
        }

        const user = await db.user.findUnique({ where: { githubId: githubUser.id } });
        if (!user) {
            res.status(401).json({ error: "unauthorized" });
            return;
        }

        const authReq = req as AuthenticatedRequest;
        authReq.userId = user.id;
        authReq.githubUser = githubUser;
        next();
    } catch (err) {
        console.error("requireAuth failed:", err);
        res.status(500).json({ error: "auth check failed" });
    }
}

export function getUserId(req: Request): string | null {
    return (req as AuthenticatedRequest).userId ?? null;
}
