let first = true;
export default {
  async fetch(r, e) {
    const start = Date.now(),
      cold = first;
    first = false;
    const [_, op, region] = new URL(r.url).pathname.split("/");
    let rec = {};
    if (op !== "bind") {
      const stub = e.AUTH.get(e.AUTH.idFromName(region), { locationHint: region });
      const t = Date.now();
      const res = await stub.fetch("https://internal/" + (op === "do" ? "empty" : "read"));
      rec = await res.json();
      rec.round = Date.now() - t;
    }
    Object.assign(rec, { owner: Date.now() - start, ownerCold: cold });
    console.log(JSON.stringify(rec));
    return Response.json(rec);
  },
};
