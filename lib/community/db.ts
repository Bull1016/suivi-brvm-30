import type { Pool } from "pg";

/** Query function of the community database (satisfied by a `pg` pool). */
export type Database = {
  query<Row>(text: string, values?: unknown[]): Promise<{ rows: Row[] }>;
};

let current: { url: string; pool: Pool } | null = null;

/**
 * Returns the Postgres pool, opened on first use. `pg` is loaded on demand: the functions that only
 * serve quotations never pay for it.
 */
export async function getPool(url: string): Promise<Pool> {
  if (current?.url === url) return current.pool;
  const { default: pg } = await import("pg");
  // Few connections per instance: Vercel runs many of them, behind the pooler of Neon.
  const pool = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
  // An idle connection closed by the server must not stop the process.
  pool.on("error", (error) => console.error("Idle Postgres connection lost:", error));
  current = { url, pool };
  return pool;
}
