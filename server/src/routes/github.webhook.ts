import { Router, type Request, type Response } from "express";
import { verifySignature } from "../middleware/verifySignature.js";
import { getQueueRedisConnection } from "../lib/redis.client.js";
import { db } from "../lib/prisma.js";

type RepoRef = { full_name?: string };

async function upsertInstallationRepos(repos: RepoRef[], installationId: number): Promise<void> {
    for (const r of repos) {
        const [owner, name] = (r.full_name ?? "").split("/");
        if (!owner || !name) continue;
        await db.repository.upsert({
            where: { owner_name: { owner, name } },
            update: { installationId },
            create: { owner, name, installationId },
        });
    }
}

async function clearInstallationRepos(repos: RepoRef[]): Promise<void> {
    for (const r of repos) {
        const [owner, name] = (r.full_name ?? "").split("/");
        if (!owner || !name) continue;
        await db.repository.updateMany({
            where: { owner, name },
            data: { installationId: null },
        });
    }
}

const router = Router();

router.post("/webhook/github", async (req: Request, res: Response) => {
    const secret = process.env.GITHUB_SECRET;
    if (!secret) {
        console.error("GITHUB_SECRET is not configured");
        return res.status(500).send("server misconfigured");
    }

    if (!verifySignature(req, secret)) {
        console.log("invalid signature");
        return res.status(401).send("invalid signature");
    }

    const event = req.headers["x-github-event"];
    console.log("github event received:", event);

    if (event === "installation") {
        const payload = req.body;
        const installationId = payload.installation?.id;
        const repos: RepoRef[] = Array.isArray(payload.repositories) ? payload.repositories : [];

        try {
            if (payload.action === "created" && typeof installationId === "number") {
                await upsertInstallationRepos(repos, installationId);
                console.log(`Installed app on ${repos.length} repo(s) (installationId=${installationId})`);
            } else if (payload.action === "deleted") {
                await clearInstallationRepos(repos);
                console.log(`Uninstalled app from ${repos.length} repo(s)`);
            }
        } catch (err) {
            console.error("Failed to handle installation event:", err);
            return res.status(500).send("failed to process installation");
        }
    }

    if (event === "installation_repositories") {
        const payload = req.body;
        const installationId = payload.installation?.id;

        try {
            if (Array.isArray(payload.repositories_added) && typeof installationId === "number") {
                await upsertInstallationRepos(payload.repositories_added, installationId);
            }
            if (Array.isArray(payload.repositories_removed)) {
                await clearInstallationRepos(payload.repositories_removed);
            }
        } catch (err) {
            console.error("Failed to handle installation_repositories event:", err);
            return res.status(500).send("failed to process installation repositories");
        }
    }

    if (event === "push") {
        const payload = req.body;
        console.log("push:", {
            repo: payload.repository?.full_name,
            ref: payload.ref,
            after: payload.after,
        });
    }

    if (event === "pull_request") {
        const payload = req.body;
        const installationId = payload.installation?.id;
        const owner = payload.repository?.owner?.login;
        const repo = payload.repository?.name;
        const prNumber = payload.pull_request?.number;

        if (
            (payload.action === "opened" || payload.action === "synchronize") &&
            owner &&
            repo &&
            typeof prNumber === "number"
        ) {
            if (typeof installationId !== "number") {
                console.warn(
                    `Missing installationId on ${owner}/${repo}#${prNumber} — make sure this event came from the GitHub App (and disable the old repo webhook)`,
                );
                return res.status(200).send("ignored (no installationId)");
            }

            try {
                await db.repository.upsert({
                    where: { owner_name: { owner, name: repo } },
                    update: { installationId },
                    create: { owner, name: repo, installationId },
                });

                const redis = await getQueueRedisConnection();
                const queueLength = await redis.lPush(
                    "reviewQueue",
                    JSON.stringify({
                        owner,
                        repo,
                        prNumber,
                        installationId,
                        prTitle: payload.pull_request?.title ?? null,
                        prAuthor: payload.pull_request?.user?.login ?? null,
                        commitSHA: payload.pull_request?.head?.sha ?? null,
                    }),
                );
                console.log(
                    `Queued PR ${payload.action}: ${owner}/${repo}#${prNumber} (installationId=${installationId}, queueLength=${queueLength})`,
                );
            } catch (err) {
                console.error(`Failed to queue PR ${owner}/${repo}#${prNumber}:`, err);
                return res.status(500).send("failed to queue review");
            }
        }
    }

    return res.status(200).send("Success!");
});

export default router;
