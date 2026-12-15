export class Probe {
  constructor(state, env) {
    this.env = env;
    this.first = true;
  }
  async fetch(request) {
    const start = Date.now(),
      cold = this.first;
    this.first = false;
    const out = { cold, db: 0, sql: 0 };
    if (request.url.endsWith("/read")) {
      const r = await this.env.CAT.withSession("first-primary")
        .prepare(
          "SELECT d.product_id FROM catalog_search_documents d INDEXED BY idx_search_popular_stable WHERE suppressed=0 ORDER BY fore_bestseller_score DESC,external_book_id LIMIT 24",
        )
        .all();
      if (!r.success || !r.meta.served_by_primary || r.results.length !== 24)
        throw Error("receipt");
      Object.assign(out, {
        db: Date.now() - start,
        sql: r.meta.timings?.sql_duration_ms ?? r.meta.duration,
        primary: r.meta.served_by_colo,
      });
    }
    out.wall = Date.now() - start;
    console.log(JSON.stringify(out));
    return Response.json(out);
  }
}
export default {
  fetch() {
    return new Response(null, { status: 404 });
  },
};
