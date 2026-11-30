import type { CatalogDB } from "../features/fore/catalog-model.server";

type Statement = ReturnType<CatalogDB["prepare"]>;
type Result = { results: unknown[]; success?: boolean };
type Pending = {
  statement: Statement;
  resolve: (result: Result) => void;
  reject: (error: unknown) => void;
};
type SessionDb = CatalogDB & {
  withSession?: (mode: "first-primary" | "first-unconstrained") => CatalogDB;
};

/** Batch independent reads already admitted by the native legal/commerce fence.
 * No cache, no cross-request state, no change to mutations or their admission.
 * Only the recovery detail/profile handlers create this request-owned facade. */
export function recoveryReadBatch(db: SessionDb): CatalogDB {
  const pending: Pending[] = [];
  let scheduled = false;
  const issued = new WeakMap<Statement, Statement>();

  async function flush() {
    scheduled = false;
    const group = pending.splice(0, 24);
    if (!group.length) return;
    if (pending.length) schedule();
    try {
      const results = (await db.batch(group.map((read) => read.statement))) as Result[];
      if (
        !Array.isArray(results) ||
        results.length !== group.length ||
        results.some((result) => !Array.isArray(result?.results) || result.success === false)
      )
        throw Error("recovery_read_batch_incomplete");
      group.forEach((read, i) => read.resolve(results[i]));
    } catch (error) {
      group.forEach((read) => read.reject(error));
    }
  }

  function schedule() {
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(() => void flush());
    }
  }

  function read(statement: Statement): Promise<Result> {
    return new Promise((resolve, reject) => {
      pending.push({ statement, resolve, reject });
      schedule();
    });
  }

  function wrap(statement: Statement, readOnly: boolean): Statement {
    const result: Statement = {
      bind: (...values) => wrap(statement.bind(...values), readOnly),
      first: async <T>() =>
        readOnly
          ? (((await read(statement)).results[0] as T | undefined) ?? null)
          : statement.first<T>(),
      all: async <T>() =>
        readOnly ? ((await read(statement)) as { results: T[] }) : statement.all<T>(),
      run: () => statement.run(),
    };
    issued.set(result, statement);
    return Object.freeze(result);
  }

  return Object.freeze({
    prepare(sql: string) {
      // The underlying facade must admit every statement before it can be queued.
      return wrap(db.prepare(sql), /^\s*(?:SELECT|WITH)\b/i.test(sql));
    },
    batch(statements: Statement[]) {
      return db.batch(statements.map((statement) => issued.get(statement) || statement));
    },
    ...(db.withSession
      ? {
          withSession: (mode: "first-primary" | "first-unconstrained") =>
            recoveryReadBatch(db.withSession!(mode)),
        }
      : {}),
  });
}
