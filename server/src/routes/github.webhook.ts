import { Router, type Request, type Response } from "express";
import { verifySignature } from "../middleware/verifySignature.js";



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
        // const installationId = payload.installation.id;
        // const owner = payload.repository.owner.login;
        // const repo = payload.repository.name;
        // const prNumber = payload.pull_request.number;
        console.log(payload.action)
        // console.log("Owner Detial", installationId, owner, repo, prNumber)

        // if (payload.action === "opened" || payload.action === "synchronize") {
        //     if (payload.action === "opened") {
        //         console.log("Header action is opened")
        //     }
        // }
    }

    if (event === "pull_request") {
        const payload = req.body;
        const installationId = payload.installation.id;
        const owner = payload.repository.owner.login;
        const repo = payload.repository.name;
        const prNumber = payload.pull_request.number;

        if (payload.action === "opened" || payload.action === "synchronize") {
            if (payload.action === "opened") {
                console.log("Header action is opened")
            }
        }
    }

    return res.status(200).send("Success!");
});

export default router;