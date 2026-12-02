import { spawnSync } from "node:child_process";
import { candidateDeploymentEnvironment } from "./native-app-authorization.mjs";

const env = candidateDeploymentEnvironment(process.env);
const result = spawnSync(
  "npm",
  [
    "exec",
    "--yes",
    "--package=wrangler@4.151.0",
    "--",
    "wrangler",
    "deploy",
    "--config",
    "wrangler.frontend.production.toml",
  ],
  { stdio: "inherit", env },
);
if (result.error || result.status !== 0) process.exit(1);
