// Starts the production build on a free port, for the tests in this folder.
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "../..");
const NEXT = path.join(ROOT, "node_modules/next/dist/bin/next");

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export async function startSite(env) {
  const port = await freePort();
  const site = { origin: `http://127.0.0.1:${port}`, log: "" };
  site.process = spawn(
    process.execPath,
    [NEXT, "start", "-p", String(port), "-H", "127.0.0.1"],
    {
      cwd: ROOT,
      // Empty strings stop a developer's own .env.local from taking effect.
      env: {
        ...process.env,
        CRM_INTEGRATION_ENABLED: "",
        CRM_TEST_MODE: "",
        CRM_LIVE_ENQUIRIES: "",
        CRM_TEST_API_KEY: "",
        CRM_API_URL: "",
        CRM_API_KEY: "",
        CRM_QUEUE_ENCRYPTION_KEY: "",
        UPSTASH_REDIS_REST_URL: "",
        UPSTASH_REDIS_REST_TOKEN: "",
        INVENTORY_TEST_API_URL: "",
        INVENTORY_TEST_API_KEY: "",
        INVENTORY_DRAFT_API_URL: "",
        INVENTORY_DRAFT_API_KEY: "",
        INVENTORY_LIVE_ENABLED: "",
        INVENTORY_LIVE_API_URL: "",
        INVENTORY_LIVE_API_KEY: "",
        VERCEL_ENV: "",
        ...env,
      },
    },
  );
  site.process.stdout.on("data", (data) => (site.log += data));
  site.process.stderr.on("data", (data) => (site.log += data));

  for (let attempt = 0; attempt < 150; attempt++) {
    if (site.process.exitCode !== null) break;
    try {
      await fetch(`${site.origin}/robots.txt`);
      return site;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error(`The site did not start:\n${site.log}`);
}
