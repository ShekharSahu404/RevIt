import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "@octokit/rest";

export async function getOctokit(installationId: number): Promise<Octokit> {
    const appId = process.env.GITHUB_APP_ID;
    const rawPrivateKey = process.env.GITHUB_PRIVATE_KEY;

    if (!appId || !rawPrivateKey) {
        throw new Error("GITHUB_APP_ID and GITHUB_PRIVATE_KEY must be configured");
    }

    const privateKey = rawPrivateKey.replace(/\\n/g, "\n");
    const auth = createAppAuth({
        appId,
        privateKey,
        installationId,
    });

    const installationAuth = await auth({ type: "installation" });
    return new Octokit({ auth: installationAuth.token });
}
