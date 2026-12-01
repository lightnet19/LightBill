import "dotenv/config";
import { defineConfig } from "prisma/config";

// SQLite (default) and PostgreSQL each have their own schema copy and
// migration history; the provider follows DATABASE_URL.
const url = process.env["DATABASE_URL"];
const postgres = /^postgres(ql)?:\/\//.test(url ?? "");
const dir = postgres ? "prisma/postgresql" : "prisma";

export default defineConfig({
  schema: `${dir}/schema.prisma`,
  migrations: {
    path: `${dir}/migrations`,
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url,
    ...(process.env["SHADOW_DATABASE_URL"] ? { shadowDatabaseUrl: process.env["SHADOW_DATABASE_URL"] } : {}),
  },
});
