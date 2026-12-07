// Integration tests write to the target instance, so the URL must be explicit:
// never fall back to the everyday instance on port 4173.
const url = process.argv[2] || process.env.JOB_RADAR_URL;
if (!url) {
  console.error("Usage: node --import tsx tests/integration/<test>.mjs <base-url>  (or set JOB_RADAR_URL)");
  process.exit(2);
}
export const baseUrl = url.replace(/\/$/, "");
