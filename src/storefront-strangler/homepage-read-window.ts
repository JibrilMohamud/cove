// A read can serve multiple overlapping requests only when it starts AFTER
// every participant arrived. Never join an in-flight read or retain its result.
export class HomepageReadWindow<T> {
  private pending = new WeakMap<object, { result: Promise<T>; count: number }>();

  read(model: object, query: () => Promise<T>): Promise<T> {
    const group = this.pending.get(model);
    if (group) {
      if (group.count >= 32) return Promise.reject(Error("shelf_window_full"));
      group.count++;
      return group.result;
    }
    const result = new Promise<void>((resolve) => setTimeout(resolve, 25)).then(() => {
      this.pending.delete(model);
      return query();
    });
    this.pending.set(model, { result, count: 1 });
    return result;
  }
}
