import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "../../shared/types.js";
import type { Config } from "../config.js";
import { hash, id } from "../storage/store.js";
import type { WorkflowQueue } from "../storage/workflow-queue.js";
import type { PolicyStorage } from "./storage.js";
const derive = promisify(scrypt);
const cookie = "hu_reviewer";
const lifetime = 60 * 60 * 1000;
export type Reviewer = {
  session_hash: string;
  access_actor: "course-reviewer";
  csrf: string;
  expires_at: number;
};
const denied = () => new AppError("FORBIDDEN", 403);

export class ReviewerAccess {
  constructor(
    private readonly policy: PolicyStorage,
    private readonly config: Config,
    private readonly queue: WorkflowQueue,
  ) {}

  private signingSecret() {
    const secret = this.config.reviewerSigningSecret;
    if (!secret || Buffer.byteLength(secret) < 32)
      throw new AppError("POLICY_AUTH_NOT_CONFIGURED", 503);
    return secret;
  }
  private sign(seed: string) {
    return createHmac("sha256", this.signingSecret())
      .update(seed)
      .digest("hex");
  }
  private cookieOptions() {
    return {
      path: "/api/v1/internal/policy",
      httpOnly: true,
      sameSite: "strict" as const,
      secure: this.config.origin.startsWith("https:"),
    };
  }
  private origin(request: FastifyRequest) {
    if (request.headers.origin !== this.config.origin) throw denied();
  }

  async login(request: FastifyRequest, reply: FastifyReply, password: unknown) {
    this.origin(request);
    if (!(await this.queue.countRequest("reviewer-login", request.ip, 5)))
      throw new AppError("RATE_LIMITED", 429, true);
    if (
      !(await this.queue.countRequest("reviewer-login-global", "reviewer", 30))
    )
      throw new AppError("RATE_LIMITED", 429, true);
    const fields = /^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(
      this.config.reviewerVerifier ?? "",
    );
    this.signingSecret();
    if (!fields) throw new AppError("POLICY_AUTH_NOT_CONFIGURED", 503);
    if (
      typeof password !== "string" ||
      password.length < 1 ||
      Buffer.byteLength(password) > 1024
    )
      throw denied();
    const actual = (await derive(
      password,
      Buffer.from(fields[1], "hex"),
      64,
    )) as Buffer;
    if (!timingSafeEqual(actual, Buffer.from(fields[2], "hex"))) throw denied();
    const seed = randomBytes(32).toString("hex"),
      csrf = id(),
      expires_at = Date.now() + lifetime;
    await this.policy.db.transaction(async () => {
      await this.policy.db
        .prepare("DELETE FROM policy_reviewer_sessions WHERE expires_at<=?")
        .run(Date.now());
      await this.policy.db
        .prepare("INSERT INTO policy_reviewer_sessions VALUES(?,?,?)")
        .run(hash(seed), csrf, expires_at);
    });
    reply.setCookie(cookie, `${seed}.${this.sign(seed)}`, {
      ...this.cookieOptions(),
      maxAge: lifetime / 1000,
    });
    return {
      authenticated: true,
      csrf_token: csrf,
      expires_at: new Date(expires_at).toISOString(),
    };
  }

  async authorize(request: FastifyRequest, write = false): Promise<Reviewer> {
    const value = request.cookies[cookie];
    if (!value) throw new AppError("UNAUTHORIZED", 401);
    const parts = /^([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(value);
    if (
      !parts ||
      !timingSafeEqual(
        Buffer.from(parts[2], "hex"),
        Buffer.from(this.sign(parts[1]), "hex"),
      )
    )
      throw new AppError("UNAUTHORIZED", 401);
    const session_hash = hash(parts[1]);
    const row = await this.policy.db
      .prepare(
        "SELECT csrf,expires_at FROM policy_reviewer_sessions WHERE id=? AND expires_at>?",
      )
      .get<{ csrf: string; expires_at: number }>(session_hash, Date.now());
    if (!row) throw new AppError("UNAUTHORIZED", 401);
    if (write) {
      this.origin(request);
      if (request.headers["x-csrf-token"] !== row.csrf) throw denied();
    }
    return { ...row, session_hash, access_actor: "course-reviewer" };
  }

  async logout(request: FastifyRequest, reply: FastifyReply) {
    const reviewer = await this.authorize(request, true);
    await this.policy.db
      .prepare("DELETE FROM policy_reviewer_sessions WHERE id=?")
      .run(reviewer.session_hash);
    reply.clearCookie(cookie, this.cookieOptions());
  }
}
