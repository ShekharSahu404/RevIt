import "dotenv/config";
import app from "./api/app.js";

const PORT = Number(process.env.API_PORT) || 3001;

app.listen(PORT, () => {
    console.log(`API service listening on port ${PORT}`);
});
