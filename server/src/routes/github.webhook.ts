import { Router, type Request, type Response } from "express";
import { verifySignature } from "../middleware/verifySignature.js";
import { getOctokit } from "../github/client.js";
import { getDifferenceData } from "../github/pr.js";

const router = Router();

router.post("/webhook/github", (req: Request, res: Response) => {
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
            console.log(`PR ${payload.action}:`, {
                installationId,
                owner,
                repo,
                prNumber,
            });

            // Respond fast (<10s) to GitHub, then fetch the diff asynchronously.
            // Later, move this work onto a Redis queue + worker process.
            const octokit = getOctokit();
            getDifferenceData(octokit, owner, repo, prNumber)
                .then((diff) => {
                    console.log(`--- DIFF ${owner}/${repo}#${prNumber} ---`);
                    console.log(diff);
                })
                .catch((err) => {
                    console.error(`Failed to fetch diff for ${owner}/${repo}#${prNumber}:`, err);
                });
        }
    }

    return res.status(200).send("Success!");
});

export default router;