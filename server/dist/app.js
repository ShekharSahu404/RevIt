import express from "express";
import githubWebhookRouter from "./routes/github.webhook.js";
const app = express();
app.use(express.json({
    verify: (req, _res, buf) => {
        req.rawBody = buf;
    },
}));
app.use(githubWebhookRouter);
app.get("/health", (_req, res) => {
    return res.status(200).json({ status: "OK" });
});
export default app;
//# sourceMappingURL=app.js.map