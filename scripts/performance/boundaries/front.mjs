let first = true;
const page = "<html><body>" + "Cove reading room ".repeat(3970) + "</body></html>";
export default {
  async fetch(r, e) {
    const start = Date.now(),
      cold = first;
    first = false;
    const path = new URL(r.url).pathname;
    if (
      Date.now() > Number(e.END) ||
      r.method !== "GET" ||
      !/^\/(minimal|presentation|bind|do|read|east|smart|primary)$/.test(path) ||
      !(await e.LIMIT.limit({ key: "exp" })).success
    )
      return new Response(null, { status: 404 });
    let rec = { cold, colo: r.cf.colo, ray: r.headers.get("cf-ray") };
    if (path !== "/minimal" && path !== "/presentation") {
      const mode = path === "/east" ? "EAST" : path === "/smart" ? "SMART" : "EDGE";
      const t = Date.now();
      const res = await e[mode].fetch(
        "https://internal" + path + "/" + (path === "/primary" ? "enam" : "wnam"),
      );
      rec.placement = res.headers.get("cf-placement");
      rec.nested = await res.json();
      rec.service = Date.now() - t;
    }
    rec.front = Date.now() - start;
    console.log(JSON.stringify(rec));
    return new Response(path === "/presentation" ? page : "ok", {
      headers: {
        "cache-control": "no-store",
        "x-measure": JSON.stringify(rec),
        "x-revision": e.REVISION,
      },
    });
  },
};
