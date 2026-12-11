import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  pgPool: Pool | undefined;
};

function createPool(): Pool {
  const connectionString =
    process.env.NETLIFY_DATABASE_URL ??
    process.env.DATABASE_URL ??
    process.env.POSTGRES_URL ??
    (process.env.NODE_ENV !== "production"
      ? "postgresql://postgres:postgres@localhost:5432/higbee_quiz_show"
      : undefined);

  if (!connectionString) {
    throw new Error(
      "Missing database connection string: set NETLIFY_DATABASE_URL, DATABASE_URL, or POSTGRES_URL.",
    );
  }

  return new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
  });
}

export const pool = globalForDb.pgPool ?? createPool();
globalForDb.pgPool = pool;

export const db = drizzle(pool, { schema });
export type Database = typeof db;
