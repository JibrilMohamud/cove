// A read can serve multiple overlapping requests only when it starts AFTER
// every participant arrived. Never join an in-flight read or retain its result.
//
// An idle model starts its read at once (after the current task, so callers in
// the same turn still share it). Only while a read is already in flight does a
// new group wait the batching window, bounding primary reads under bursts.
const BATCH_MS = 25;

export class HomepageReadWindow<T> {
  private pending = new WeakMap<object, { result: Promise<T>; count: number }>();
  private inflight = new WeakMap<object, number>();

  read(model: object, query: () => Promise<T>): Promise<T> {
    const group = this.pending.get(model);
    if (group) {
      if (group.count >= 32) return Promise.reject(Error("shelf_window_full"));
      group.count++;
      return group.result;
    }
    const busy = (this.inflight.get(model) ?? 0) > 0;
    const result = new Promise<void>((resolve) => setTimeout(resolve, busy ? BATCH_MS : 0)).then(
      async () => {
        this.pending.delete(model);
        this.inflight.set(model, (this.inflight.get(model) ?? 0) + 1);
        try {
          return await query();
        } finally {
          this.inflight.set(model, (this.inflight.get(model) ?? 1) - 1);
        }
      },
    );
    this.pending.set(model, { result, count: 1 });
    return result;
  }
}
