import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { getMe } from "../controllers/user.controller.js";
import { getDashboard } from "../controllers/dashboard.controller.js";
import {
    getAllRepos,
    getPRDetail,
    getRepoCodeGraph,
    getRepoPRs,
} from "../controllers/repos.controller.js";
import { addApiKey, deleteApiKey, getAIUsage } from "../controllers/aiUsage.controller.js";
import {
    applyIssueFixHandler,
    fixDeploymentHandler,
    getRepoDeployments,
} from "../controllers/fixes.controller.js";

const router = Router();

// Bootstraps or updates the signed-in user from their GitHub OAuth token.
router.get("/user/me", getMe);

router.get("/dashboard", requireAuth, getDashboard);
router.get("/repos", requireAuth, getAllRepos);
router.get("/repos/:repoId/prs", requireAuth, getRepoPRs);
router.get("/repos/:repoId/prs/:prNumber", requireAuth, getPRDetail);
router.get("/repos/:repoId/code-graph", requireAuth, getRepoCodeGraph);
router.get("/repos/:repoId/deployments", requireAuth, getRepoDeployments);
router.post("/deployments/:id/fix", requireAuth, fixDeploymentHandler);
router.post("/issues/:issueId/apply-fix", requireAuth, applyIssueFixHandler);
router.get("/ai-usage", requireAuth, getAIUsage);
router.post("/ai-usage/keys", requireAuth, addApiKey);
router.delete("/ai-usage/keys/:id", requireAuth, deleteApiKey);

export default router;
