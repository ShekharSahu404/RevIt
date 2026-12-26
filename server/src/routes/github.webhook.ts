import { Router, type Request, type Response } from "express";
import { verifySignature } from "../middleware/verifySignature.js";
import { getOctokit } from "../github/client.js";
import { getDifferenceData } from "../github/pr.js";
import { formatReviewComment, type ParsedReview } from "../github/comment.js";
import {
    createTokenAccumulator,
    getAIReview,
    parseAIResponse,
    reviewPrompt,
    type AIKeyConfig,
} from "../ai/review.js";

const DEFAULT_RULES = {
    rules: [
        "Use clean code practices",
        "Avoid unused variables",
        "Handle errors properly",
    ],
};

async function runPRReview(owner: string, repo: string, prNumber: number): Promise<void> {
    const apiKey = process.env.OPEN_ROUTER;
    const model = process.env.OPENROUTER_MODEL;

    if (!apiKey || !model) {
        console.error("Missing OPEN_ROUTER or OPENROUTER_MODEL in environment");
        return;
    }

    const key: AIKeyConfig = { provider: "openrouter", apiKey, model };
    const usage = createTokenAccumulator();
    const octokit = getOctokit();

    const diff = await getDifferenceData(octokit, owner, repo, prNumber);
    if (!diff.trim()) {
        console.log(`Empty diff for ${owner}/${repo}#${prNumber} — skipping review`);
        return;
    }

    const prompt = reviewPrompt(diff, DEFAULT_RULES);
    const rawResponse = await getAIReview(prompt, key, usage);
    const parsed = parseAIResponse(rawResponse) as ParsedReview | null;

    if (!parsed) {
        console.error(`Failed to parse AI review for ${owner}/${repo}#${prNumber}`);
        return;
    }

    const body = formatReviewComment(parsed);
    await octokit.issues.createComment({
        owner,
        repo,
        issue_number: prNumber,
        body,
    });

    console.log(
        `Posted review comment on ${owner}/${repo}#${prNumber} (${usage.inputTokens + usage.outputTokens} tokens)`,
    );
}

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

            // Respond fast (<10s) to GitHub, then run the review asynchronously.
            // Later, move this work onto a Redis queue + worker process.
            runPRReview(owner, repo, prNumber).catch((err) => {
                console.error(`Failed to review ${owner}/${repo}#${prNumber}:`, err);
            });
        }
    }

    return res.status(200).send("Success!");
});

export default router;