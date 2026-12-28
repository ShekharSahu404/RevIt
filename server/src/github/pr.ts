import type { Octokit } from "@octokit/rest";

export const DEFAULT_RULES = {
    rules: [
        "Use clean code practices",
        "Avoid unused variables",
        "Handle errors properly",
    ],
};

export async function getDifferenceData(
    octokit: Octokit,
    owner: string,
    repo: string,
    pull_number: number
): Promise<string> {
    const diff = await octokit.request(
        "GET /repos/{owner}/{repo}/pulls/{pull_number}",
        {
            owner,
            repo,
            pull_number,
            headers: {
                accept: "application/vnd.github.v3.diff",
            },
        }
    );
    return diff.data as unknown as string;
}

export async function getReviewRules(
    octokit: Octokit,
    owner: string,
    repo: string
): Promise<Record<string, unknown>> {
    try {
        const response = await octokit.repos.getContent({
            owner,
            repo,
            path: ".reviewrc.json",
        });

        if (
            Array.isArray(response.data) ||
            response.data.type !== "file" ||
            !("content" in response.data)
        ) {
            return DEFAULT_RULES;
        }

        const content = Buffer.from(response.data.content, "base64").toString("utf-8");
        const parsed = JSON.parse(content) as Record<string, unknown>;
        console.log(`Loaded .reviewrc.json from ${owner}/${repo}`);
        return parsed;
    } catch (err: unknown) {
        const status = (err as { status?: number })?.status;
        if (status === 404) {
            console.log(`No .reviewrc.json found in ${owner}/${repo} — using default rules`);
        } else {
            console.warn(
                `Failed to load .reviewrc.json from ${owner}/${repo} — using default rules:`,
                err instanceof Error ? err.message : err,
            );
        }
        return DEFAULT_RULES;
    }
}
