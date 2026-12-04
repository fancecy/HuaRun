import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import type { Client, InValue, Row, Transaction } from "@libsql/client";

// Separate local clients share SQLite's native writer. Avoid reusing a native
// connection after a conflicting BEGIN within the same process.
const localOperations = new Map<string, Promise<void>>();

// A transaction is scoped to the current async operation. Separate requests
// use separate libSQL streams, including when a warm function is reused.
export class SqlDatabase {
  private readonly scope = new AsyncLocalStorage<{
    tx: Transaction;
    write: boolean;
  }>();
  private readonly writeGuard = new AsyncLocalStorage<() => Promise<void>>();
  constructor(
    private readonly client: Client,
    private readonly localFile?: string,
  ) {}

  private async outsideTransaction<T>(work: () => Promise<T>): Promise<T> {
    if (!this.localFile || this.scope.getStore()) return work();
    const before = localOperations.get(this.localFile) ?? Promise.resolve();
    let release!: () => void;
    const tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    localOperations.set(this.localFile, tail);
    await before;
    try {
      return await work();
    } finally {
      if (localOperations.get(this.localFile) === tail)
        localOperations.delete(this.localFile);
      release();
    }
  }

  guardWrites<T>(guard: () => Promise<void>, work: () => Promise<T>) {
    return this.writeGuard.run(guard, work);
  }

  private get connection() {
    return this.scope.getStore()?.tx ?? this.client;
  }

  prepare(sql: string) {
    const execute = (args: InValue[]) =>
      this.outsideTransaction(() => this.connection.execute({ sql, args }));
    return {
      get: async <T = Row>(...args: InValue[]) =>
        (await execute(args)).rows[0] as T | undefined,
      all: async <T = Row>(...args: InValue[]) =>
        (await execute(args)).rows as T[],
      run: async (...args: InValue[]) => ({
        changes: (await execute(args)).rowsAffected,
      }),
    };
  }

  exec(sql: string) {
    return this.outsideTransaction(() => this.connection.executeMultiple(sql));
  }

  async transaction<T>(
    work: () => T | Promise<T>,
    mode: "read" | "write" = "write",
  ): Promise<T> {
    const enclosing = this.scope.getStore();
    if (enclosing) {
      if (mode === "write" && !enclosing.write)
        throw new Error("SQL_WRITE_IN_READ_TRANSACTION");
      return work();
    }
    return this.outsideTransaction(() => this.begin(work, mode));
  }

  private async begin<T>(work: () => T | Promise<T>, mode: "read" | "write") {
    let tx: Transaction;
    for (let retry = 0; ; retry++) {
      try {
        tx = await this.client.transaction(mode);
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== "SQLITE_BUSY") throw error;
        // A failed native BEGIN can leave a borrowed statement in progress.
        // Reconnect only before entering the callback, while the file gate is held.
        if (this.localFile) await this.client.reconnect();
        if (retry >= 6) throw error;
        await sleep(20 * (retry + 1));
      }
    }
    try {
      const output = await this.scope.run(
        { tx, write: mode === "write" },
        async () => {
          if (mode === "write") await this.writeGuard.getStore()?.();
          return work();
        },
      );
      await tx.commit();
      return output;
    } catch (error) {
      if (!tx.closed) await tx.rollback().catch(() => undefined);
      throw error;
    } finally {
      tx.close();
    }
  }

  close() {
    this.client.close();
  }
}
