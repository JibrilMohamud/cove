import { WorkerEntrypoint } from "cloudflare:workers";
type Env = {
  LEGAL_AUTHORITY: { getByName(name: string): { releaseReadiness(): Promise<unknown> } };
};
// A separate named port exposes only aggregate readiness. It has no caller
// supplied commands, SQL, object name, rights scope or payment operation.
export class CoveReleaseReadiness extends WorkerEntrypoint<Env> {
  async inspect() {
    return this.env.LEGAL_AUTHORITY.getByName("cove-staged-legal-global-v1").releaseReadiness();
  }
}
