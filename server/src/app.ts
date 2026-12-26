import express, { type Request } from "express";
import githubWebhookRouter from "./routes/github.webhook.js";
import dotenv from "dotenv";



dotenv.config();

export type RawBodyRequest = Request & { rawBody?: Buffer };

const app = express();

app.use(
    express.json({
        verify: (req, _res, buf) => {
            (req as RawBodyRequest).rawBody = buf;
        },
    })
);

app.use(githubWebhookRouter);

app.get("/health", (_req, res) => {
    return res.status(200).json({ status: "OK" });
});

export default app;