import "dotenv/config";
import { createQueueWorkerClient } from "./lib/redis.client.js";
import { runPRReview, type PRReviewJobData } from "./services/review.service.js";

export async function workersOn(): Promise<void> {
    const client = await createQueueWorkerClient();
    console.log("PR review worker listening on reviewQueue...");

    while (true) {
        const gettingData = await client.brPop("reviewQueue", 0);
        if (!gettingData) continue;

        try {
            const job = JSON.parse(gettingData.element) as PRReviewJobData;
            console.log(`Processing PR review: ${job.owner}/${job.repo}#${job.prNumber}`);
            await runPRReview(job);
        } catch (err) {
            console.error("PR review job error:", err);
        }
    }
}

workersOn().catch((err) => {
    console.error("Worker failed to start:", err);
    process.exit(1);
});
