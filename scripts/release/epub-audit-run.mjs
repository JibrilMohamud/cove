import { open, readFile, rename, unlink } from "node:fs/promises";
import { auditPage } from "./epub-audit-page.mjs";

// Use a dedicated read-only credential. Never pass the token as an argument.
// Each invocation processes at most 32 pages with one object read in flight.
const root = process.argv[2],
  token = process.env.COVE_MEDIA_AUDIT_READ_TOKEN;
if (!root || !token) throw Error("Supply a checkpoint directory and COVE_MEDIA_AUDIT_READ_TOKEN");
async function request({ method, path, body }) {
  const r = await fetch("https://api.cloudflare.com/client/v4" + path, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(60000),
    headers: {
      authorization: "Bearer " + token,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (method === "GET" && r.status === 404) return null;
  if (r.status !== 200) throw Error("Cloudflare audit HTTP " + r.status);
  if (body) return r.json();
  const chunks = [];
  let size = 0;
  for await (const chunk of r.body) {
    size += chunk.length;
    if (size > 67108864) return "oversize";
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}
const lock = await open(root + "/audit.lock", "wx", 0o600);
try {
  const state = root + "/cursor.json";
  let {
    next = "",
    done = false,
    index = 0,
    exceptions = 0,
  } = await readFile(state, "utf8").then(JSON.parse, (e) => {
    if (e.code !== "ENOENT") throw e;
    return {};
  });
  async function save(path, value) {
    const file = await open(path + ".tmp", "w", 0o600);
    try {
      await file.writeFile(JSON.stringify(value) + "\n");
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(path + ".tmp", path);
  }
  for (let i = 0; i < 32 && !done; i++) {
    const page = await auditPage(request, next);
    await save(root + "/page-" + index + ".json", page);
    index++;
    exceptions += page.receipts.filter((x) => x.state !== "matched").length;
    next = page.next;
    done = page.done;
    await save(state, { next, done, index, exceptions });
  }
  console.log(JSON.stringify({ done, index, exceptions }));
  if (exceptions) process.exitCode = 1;
} finally {
  await lock.close();
  await unlink(root + "/audit.lock");
}
