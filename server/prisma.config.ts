import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
    schema: "prisma/schema.prisma",
    migrations: {
        path: "prisma/migrations",
    },
    datasource: {
        // Use Neon's direct (unpooled) connection for migrations when available.
        url: process.env["DATABASE_URL_UNPOOLED"] ?? process.env["DATABASE_URL"],
    },
});
