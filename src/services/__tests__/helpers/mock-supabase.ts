import { vi } from "vitest";

type QueryError = { message: string; code?: string };
interface QueryResult { data: unknown; error: unknown }

interface QueryLogEntry {
  table: string;
  ops: Array<[string, unknown[]]>;
}

/**
 * Minimal chainable, thenable builder mirroring the subset of the Supabase
 * Postgrest builder the services use (select/eq/order/in/maybeSingle/single/
 * limit/range, plus insert/update/upsert/delete for writes). Resolves to a
 * per-table result so services can be exercised without a live DB.
 */
interface QueryBuilder {
  select(...args: unknown[]): QueryBuilder;
  eq(...args: unknown[]): QueryBuilder;
  order(...args: unknown[]): QueryBuilder;
  in(...args: unknown[]): QueryBuilder;
  maybeSingle(...args: unknown[]): QueryBuilder;
  single(...args: unknown[]): QueryBuilder;
  limit(...args: unknown[]): QueryBuilder;
  range(...args: unknown[]): QueryBuilder;
  gte(...args: unknown[]): QueryBuilder;
  lte(...args: unknown[]): QueryBuilder;
  neq(...args: unknown[]): QueryBuilder;
  is(...args: unknown[]): QueryBuilder;
  not(...args: unknown[]): QueryBuilder;
  match(...args: unknown[]): QueryBuilder;
  insert(payload: unknown): QueryBuilder;
  update(payload: unknown): QueryBuilder;
  upsert(payload: unknown): QueryBuilder;
  delete(): QueryBuilder;
  then(onfulfilled?: ((value: QueryResult) => unknown) | null, onrejected?: ((reason: unknown) => unknown) | null): Promise<unknown>;
  catch(onrejected?: ((reason: unknown) => unknown) | null): Promise<unknown>;
  finally(onfinally?: (() => void) | null): Promise<unknown>;
}

export interface SupabaseMock {
  from: (table: string) => QueryBuilder;
  rpc: (name: string, params?: unknown) => Promise<QueryResult>;
  auth: {
    getUser: () => Promise<{ data: { user: unknown }; error: unknown }>;
    signOut: (options?: unknown) => Promise<unknown>;
  };
  functions: { invoke: (name: string, options?: unknown) => Promise<QueryResult> };
  storage: { from: (bucket: string) => { download: (path: string) => Promise<{ data: unknown; error: unknown }> } };
  download: (path: string) => Promise<{ data: unknown; error: unknown }>;
  setRead(table: string, data: unknown, error?: unknown): void;
  setWrite(table: string, data: unknown, error?: unknown): void;
  setRpc(name: string, data: unknown, error?: unknown): void;
  setInvoke(result: QueryResult): void;
  setDownload(result: { data: unknown; error: unknown }): void;
  setUser(user: unknown, error?: unknown): void;
  queries: QueryLogEntry[];
  reset(): void;
}

function createBuilder(
  table: string,
  mode: "read" | "write",
  read: Map<string, QueryResult>,
  write: Map<string, QueryResult>,
  queries: QueryLogEntry[],
): QueryBuilder {
  const entry: QueryLogEntry = { table, ops: [] };
  queries.push(entry);
  const resolve = (): QueryResult =>
    (mode === "read" ? read.get(table) : write.get(table)) ?? { data: null, error: null };

  const chain: Record<string, unknown> = {};
  const modMethods = ["select", "eq", "order", "in", "maybeSingle", "single", "limit", "gte", "lte", "neq", "is", "not", "match", "range"];
  for (const method of modMethods) {
    chain[method] = (...args: unknown[]) => {
      entry.ops.push([method, args]);
      return chain;
    };
  }
  if (mode === "read") {
    chain.insert = (payload: unknown) => {
      entry.ops.push(["insert", [payload]]);
      return createBuilder(table, "write", read, write, queries);
    };
    chain.update = (payload: unknown) => {
      entry.ops.push(["update", [payload]]);
      return createBuilder(table, "write", read, write, queries);
    };
    chain.upsert = (payload: unknown) => {
      entry.ops.push(["upsert", [payload]]);
      return createBuilder(table, "write", read, write, queries);
    };
    chain.delete = () => {
      entry.ops.push(["delete", []]);
      return createBuilder(table, "write", read, write, queries);
    };
  }
  chain.then = (
    onfulfilled?: ((value: QueryResult) => unknown) | null,
    onrejected?: ((reason: unknown) => unknown) | null,
  ) => Promise.resolve(resolve()).then(onfulfilled ?? undefined, onrejected ?? undefined);
  chain.catch = (onrejected?: ((reason: unknown) => unknown) | null) => Promise.resolve(resolve()).catch(onrejected ?? undefined);
  chain.finally = (onfinally?: (() => void) | null) => Promise.resolve(resolve()).finally(onfinally ?? undefined);
  return chain as unknown as QueryBuilder;
}

export function createSupabaseMock(): SupabaseMock {
  const read = new Map<string, QueryResult>();
  const write = new Map<string, QueryResult>();
  const rpcResults = new Map<string, QueryResult>();
  const queries: QueryLogEntry[] = [];
  const invokeState: { result: QueryResult } = { result: { data: null, error: null } };
  const downloadState: { result: { data: unknown; error: unknown } } = { result: { data: null, error: { message: "no file" } } };
  const userState: { user: unknown; error: unknown } = { user: null, error: null };

  const rpc = vi.fn(async (name: string, _params?: unknown): Promise<QueryResult> => rpcResults.get(name) ?? { data: null, error: null });
  const invoke = vi.fn(async (_name: string, _options?: unknown): Promise<QueryResult> => invokeState.result);
  const getUser = vi.fn(async (): Promise<{ data: { user: unknown }; error: unknown }> => ({ data: { user: userState.user }, error: userState.error }));
  const signOut = vi.fn(async (): Promise<unknown> => ({ data: null, error: null }));
  const download = vi.fn(async (): Promise<{ data: unknown; error: unknown }> => downloadState.result);
  const from = vi.fn((table: string): QueryBuilder => createBuilder(table, "read", read, write, queries));
  const storageFrom = vi.fn((_bucket: string) => ({ download }));

  const mock: SupabaseMock = {
    from,
    rpc,
    auth: { getUser, signOut },
    functions: { invoke },
    storage: { from: storageFrom },
    download,
    setRead: (table, data, error) => { read.set(table, { data, error: error ?? null }); },
    setWrite: (table, data, error) => { write.set(table, { data, error: error ?? null }); },
    setRpc: (name, data, error) => { rpcResults.set(name, { data, error: error ?? null }); },
    setInvoke: (result) => { invokeState.result = result; },
    setDownload: (result) => { downloadState.result = result; },
    setUser: (user, error) => { userState.user = user; userState.error = error ?? null; },
    queries,
    reset: () => {
      read.clear();
      write.clear();
      rpcResults.clear();
      queries.length = 0;
      invokeState.result = { data: null, error: null };
      downloadState.result = { data: null, error: { message: "no file" } };
      userState.user = null;
      userState.error = null;
      rpc.mockClear();
      invoke.mockClear();
      getUser.mockClear();
      signOut.mockClear();
      download.mockClear();
      from.mockClear();
      storageFrom.mockClear();
    },
  };
  return mock;
}

/** Per-test-file singleton (Vitest isolates modules per test file). */
export const supabaseMock = createSupabaseMock();
