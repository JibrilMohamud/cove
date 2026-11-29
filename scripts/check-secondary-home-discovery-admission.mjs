import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("src/features/fore/Store.tsx", "utf8");
assert.match(source, /const \[homeDiscoveryReady, setHomeDiscoveryReady\] = useState\(false\)/);
assert.match(source, /if \(!home \|\| books\.length === 0\)/);
assert.match(source, /new IntersectionObserver\(/);
assert.match(source, /entry\.isIntersecting/);
assert.match(source, /observer\.observe\(discoveryAnchor\.current\)/);
assert.match(source, /observer\.disconnect\(\)/);
assert.match(source, /ref=\{discoveryAnchor\}/);
assert.match(source, /onClick=\{\(\) => setHomeDiscoveryReady\(true\)\}/);
assert.doesNotMatch(source, /setTimeout\(\(\) => setHomeDiscoveryReady/);
assert.match(source, /enabled: home && homeDiscoveryReady && !!visitor && books\.length > 0/);
assert.match(source, /\(merch\.isSuccess \|\| merch\.isError\)/);
assert.match(source, /const result = useQuery<CatalogResponse>\(\{/);
assert.match(source, /const catalogDisplay = result\.data\?\.preview/);
const backendWorkflow = readFileSync(".github/workflows/deploy-persistence-backend.yml", "utf8");
const deployTriggers = backendWorkflow.slice(
  backendWorkflow.indexOf("\non:\n") + 1,
  backendWorkflow.indexOf("\npermissions:\n"),
);
// The stronger release freeze removed ALL main-push production Worker deploys.
// Requiring the old Store.tsx path exclusion would encourage reverting safety.
assert.match(deployTriggers, /\n  workflow_dispatch:\n/);
assert.doesNotMatch(deployTriggers, /\n  push:\n/);
assert.match(backendWorkflow, /environment: cove-production-release-audit/);
assert.match(backendWorkflow, /inputs\.confirm_production_deploy == true/);
assert.match(backendWorkflow, /inputs\.reviewed_main_sha == github\.sha/);
console.log("Optional reads deferred; production persistence deployment stays manual-only: PASS");
