import { spawnSync } from "node:child_process";
import { candidateDeploymentEnvironment } from "./native-app-authorization.mjs";
import { verifyMaintenance } from "./verify-temporary-worker-maintenance.mjs";

const env = candidateDeploymentEnvironment(process.env);
await verifyMaintenance("full-app", {
  ...process.env,
  COVE_CF_PROD_MAINTENANCE_TOKEN: env.CLOUDFLARE_API_TOKEN,
});
const result = spawnSync(
  "npm",
  [
    "exec",
    "--yes",
    "--package=wrangler@4.151.0",
    "--",
    "wrangler",
    "versions",
    "upload",
    "--message",
    "Reviewed Cove frontend " + env.GITHUB_SHA,
    "--config",
    "wrangler.frontend.production.toml",
  ],
  { stdio: "inherit", env },
);
if (result.error || result.status !== 0) process.exit(1);
