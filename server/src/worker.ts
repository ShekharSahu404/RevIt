import "dotenv/config";
import { createQueueWorkerClient } from "./lib/redis.client.js";
import { runPRReview, type PRReviewJobData } from "./services/review.service.js";
import { runRAGPipeline, type RAGJobData } from "./services/rag.service.js";
import { runDeploymentAnalysis, type DeploymentJobData } from "./services/deployment.service.js";

async function reviewWorker(): Promise<void> {
    const client = await createQueueWorkerClient();
    console.log("PR review worker listening on reviewQueue...");

    while (true) {
        const item = await client.brPop("reviewQueue", 0);
        if (!item) continue;

        try {
            const job = JSON.parse(item.element) as PRReviewJobData;
            console.log(`Processing PR review: ${job.owner}/${job.repo}#${job.prNumber}`);
            await runPRReview(job);
        } catch (err) {
            console.error("PR review job error:", err);
        }
    }
}

async function ragWorker(): Promise<void> {
    const client = await createQueueWorkerClient();
    console.log("RAG worker listening on ragData...");

    while (true) {
        const item = await client.brPop("ragData", 0);
        if (!item) continue;

        try {
            const job = JSON.parse(item.element) as RAGJobData;
            console.log(`Processing RAG index (${job.trigger ?? "push"}): ${job.owner}/${job.repo}`);
            await runRAGPipeline(job);
        } catch (err) {
            console.error("RAG pipeline error:", err);
        }
    }
}

async function deploymentWorker(): Promise<void> {
    const client = await createQueueWorkerClient();
    console.log("Deployment worker listening on deploymentQueue...");

    while (true) {
        const item = await client.brPop("deploymentQueue", 0);
        if (!item) continue;

        try {
            const job = JSON.parse(item.element) as DeploymentJobData;
            console.log(`Processing deployment failure: ${job.owner}/${job.repo} (run ${job.deploymentId})`);
            await runDeploymentAnalysis(job);
        } catch (err) {
            console.error("Deployment analysis error:", err);
        }
    }
}

Promise.all([reviewWorker(), ragWorker(), deploymentWorker()]).catch((err) => {
    console.error("Worker failed to start:", err);
    process.exit(1);
});
