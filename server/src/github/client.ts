import { Octokit } from "@octokit/rest";

export function getOctokit(): Octokit {
    const token = process.env.GITHUB_TOKEN;
    if (!token) {
        throw new Error("GITHUB_TOKEN is not configured");
    }

    return new Octokit({ auth: token });
}
