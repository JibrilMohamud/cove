import { readFileSync } from "node:fs";
export const releaseDeployment = JSON.parse(
  readFileSync(new URL("../../docs/architecture/release-deployment.json", import.meta.url), "utf8"),
);
if (releaseDeployment.schema !== "cove.reviewed-release-deployment.v1")
  throw Error("Unrecognized release deployment manifest");
