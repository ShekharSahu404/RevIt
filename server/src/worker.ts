import "dotenv/config";
import { startWorkers } from "./workers/index.js";

startWorkers().catch((err) => {
    console.error("Worker failed to start:", err);
    process.exit(1);
});
