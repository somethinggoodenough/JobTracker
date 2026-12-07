import { workerEnv } from "./env";

export function getD1(): D1Database {
  const db = workerEnv()?.DB;
  if (!db) throw new Error("D1 数据库绑定 DB 不可用");
  return db;
}

export function getResumeBucket(): R2Bucket | undefined {
  return workerEnv()?.BUCKET;
}

/** Cheap connectivity check for /api/health. */
export async function pingDatabase() {
  await getD1().prepare("SELECT 1").first();
}
