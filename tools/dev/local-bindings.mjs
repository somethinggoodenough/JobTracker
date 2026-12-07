// Identity of the local D1/R2 data under .wrangler/state. Miniflare derives the D1 file
// name from the database id and the R2 folder from the bucket name — renaming either
// makes existing local data invisible.
export const LOCAL_D1 = {
  binding: "DB",
  database_name: "site-creator-d1",
  database_id: "00000000-0000-4000-8000-000000000000",
};
export const LOCAL_R2 = { binding: "BUCKET", bucket_name: "site-creator-r2" };
export const MIGRATIONS_DIR = "db/migrations";
