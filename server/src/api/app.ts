import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import apiRouter from "./routes/index.js";

const app = express();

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

app.use(express.json());

app.get("/health", (_req, res) => {
    res.status(200).json({ status: "OK" });
});

app.use("/api", apiRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error("Unhandled API error:", err);
    res.status(500).json({ error: "internal server error" });
});

export default app;
