import { spawnSync } from "node:child_process";
import { candidateDeploymentEnvironment } from "./native-app-authorization.mjs";
import { verifyMaintenance } from "./verify-temporary-worker-maintenance.mjs";

const env = candidateDeploymentEnvironment(process.env);
await verifyMaintenance("full-app", {
  ...process.env,
  COVE_CF_PROD_MAINTENANCE_TOKEN: env.CLOUDFLARE_API_TOKEN,
});
// The full application first, then the public edge that binds to it. Both are
// uploaded as versions only; deployment remains a separate reviewed step.
for (const config of [
  "wrangler.frontend-full.production.toml",
  "wrangler.frontend.production.toml",
]) {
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
      config,
    ],
    { stdio: "inherit", env },
  );
  if (result.error || result.status !== 0) process.exit(1);
}
