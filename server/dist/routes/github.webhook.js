import { Router } from "express";
import { verifySignature } from "../middleware/verifySignature.js";
const router = Router();
router.post("/webhook/github", (req, res) => {
    const secret = process.env.GITHUB_SECRET;
    if (!secret) {
        console.error("GITHUB_SECRET is not configured");
        return res.status(500).send("server misconfigured");
    }
    if (!verifySignature(req, secret)) {
        console.log("invalid signature");
        return res.status(401).send("invalid signature");
    }
    return res.status(200).send("Success!");
});
export default router;
//# sourceMappingURL=github.webhook.js.map