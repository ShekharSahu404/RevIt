import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import githubWebhookRouter from "./routes/github.webhook.js";
import apiRouter from "./api/routes/index.js";
import type { RawBodyRequest } from "./app.js";
import { startWorkers } from "./workers/index.js";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use((req: Request, res: Response, next: NextFunction) => {
    const allowedOrigin = process.env.FRONTEND_URL ?? req.headers.origin ?? "*";
    res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    if (allowedOrigin !== "*") {
        res.setHeader("Access-Control-Allow-Credentials", "true");
    }
    if (req.method === "OPTIONS") {
        res.sendStatus(204);
        return;
    }
    next();
});

app.use(
    express.json({
        verify: (req, _res, buf) => {
            (req as RawBodyRequest).rawBody = buf;
        },
    }),
);

app.get("/health", (_req, res) => {
    res.status(200).json({ status: "OK" });
});

app.use(githubWebhookRouter);
app.use("/api", apiRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error("Unhandled server error:", err);
    res.status(500).json({ error: "internal server error" });
});

app.listen(PORT, () => {
    console.log(`RevIt combined server listening on port ${PORT}`);
});

startWorkers().catch((err) => {
    console.error("Background workers failed to start:", err);
});
