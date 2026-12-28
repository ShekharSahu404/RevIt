import { getOctokit } from "./client.js";

const MAX_LOG_CHARS = 20_000;

export async function fetchFailedWorkflowLogs(
    installationId: number,
    owner: string,
    repo: string,
    runId: number,
): Promise<string> {
    const octokit = await getOctokit(installationId);

    const { data: jobsData } = await octokit.rest.actions.listJobsForWorkflowRun({
        owner,
        repo,
        run_id: runId,
    });

    const failedJobs = (jobsData.jobs ?? []).filter((job) => job.conclusion === "failure");
    const targetJobs = failedJobs.length > 0 ? failedJobs : (jobsData.jobs ?? []).slice(0, 3);

    let combined = "";
    for (const job of targetJobs.slice(0, 3)) {
        try {
            const logRes = await octokit.rest.actions.downloadJobLogsForWorkflowRun({
                owner,
                repo,
                job_id: job.id,
            });
            const text = typeof logRes.data === "string" ? logRes.data : String(logRes.data ?? "");
            // Keep the tail of each job log where failure messages usually appear.
            const tail = text.length > 8000 ? text.slice(-8000) : text;
            combined += `\n--- Job: ${job.name} (${job.conclusion ?? "unknown"}) ---\n${tail}`;
        } catch (err) {
            console.warn(`Could not download logs for job ${job.id}:`, err);
        }
    }

    if (combined.length > MAX_LOG_CHARS) {
        return combined.slice(-MAX_LOG_CHARS);
    }
    return combined.trim() || `Workflow run ${runId} failed (no readable job logs returned).`;
}
