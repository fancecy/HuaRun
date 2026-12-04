import { AppError } from "../../shared/types.js";
import { createHash } from "node:crypto";
import type { SqlDatabase } from "./sql.js";

export type RuleNamespace = "genuine" | "demo";
type Package = {
  release_id: string;
  release_hash: string;
  body: string;
  withdrawn: number;
};
type Active = { release_id: string; release_hash: string; generation: number };
const sha256 = (body: string) =>
  createHash("sha256").update(body).digest("hex");
const conflict = () => new AppError("VERSION_CONFLICT", 409);

export class RulePackages {
  constructor(private readonly db: SqlDatabase) {}

  active(namespace: RuleNamespace) {
    return this.db
      .prepare(
        `SELECT p.*, a.generation FROM stored_rule_active a
      JOIN stored_rule_packages p USING(namespace, release_id, release_hash)
      WHERE a.namespace=?`,
      )
      .get<Package & { generation: number }>(namespace);
  }

  pinned(namespace: RuleNamespace, id: string) {
    return this.db
      .prepare(
        "SELECT * FROM stored_rule_packages WHERE namespace=? AND release_id=?",
      )
      .get<Package>(namespace, id);
  }

  // Publication callers must authorize the reviewer and validate the content in
  // the same outer transaction before using this CAS storage primitive.
  activate(input: {
    namespace: RuleNamespace;
    id: string;
    hash: string;
    body?: string;
    expectedGeneration: number;
    operationKey: string;
    requestHash: string;
  }) {
    const {
      namespace,
      id,
      hash,
      body,
      expectedGeneration,
      operationKey,
      requestHash,
    } = input;
    return this.db.transaction(async () => {
      const existing = await this.db
        .prepare(
          `SELECT request_hash,release_id,release_hash,generation
        FROM stored_rule_transitions WHERE namespace=? AND operation_key=?`,
        )
        .get<Active & { request_hash: string }>(namespace, operationKey);
      if (existing) {
        if (existing.request_hash !== requestHash)
          throw new AppError("IDEMPOTENCY_CONFLICT", 409);
        const { request_hash: _, ...data } = existing;
        return { ...data, replayed: true };
      }
      if (
        ((await this.active(namespace))?.generation ?? 0) !== expectedGeneration
      )
        throw conflict();
      let target = await this.pinned(namespace, id);
      if (body !== undefined) {
        if (
          !/^[a-z0-9][a-z0-9-]{0,62}$/.test(id) ||
          Buffer.byteLength(body) > 4 * 1024 * 1024 ||
          sha256(body) !== hash ||
          target
        )
          throw conflict();
        await this.db
          .prepare(
            `INSERT INTO stored_rule_packages(namespace,release_id,release_hash,body)
          VALUES(?,?,?,?)`,
          )
          .run(namespace, id, hash, body);
        target = await this.pinned(namespace, id);
      }
      if (
        !target ||
        target.release_hash !== hash ||
        target.withdrawn ||
        sha256(target.body) !== hash
      )
        throw conflict();
      const generation = expectedGeneration + 1;
      const updated = await this.db
        .prepare(
          `INSERT INTO stored_rule_active VALUES(?,?,?,?)
        ON CONFLICT(namespace) DO UPDATE SET release_id=excluded.release_id,
        release_hash=excluded.release_hash,generation=excluded.generation
        WHERE stored_rule_active.generation=?`,
        )
        .run(namespace, id, hash, generation, expectedGeneration);
      if (updated.changes !== 1) throw conflict();
      await this.db
        .prepare("INSERT INTO stored_rule_transitions VALUES(?,?,?,?,?,?)")
        .run(namespace, operationKey, requestHash, id, hash, generation);
      return {
        release_id: id,
        release_hash: hash,
        generation,
        replayed: false,
      };
    });
  }
}
