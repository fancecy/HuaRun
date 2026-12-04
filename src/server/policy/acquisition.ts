import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { AppError } from "../../shared/types.js";
import type { PolicySource } from "./sources.js";

export const sourceLimits = {
  bytes: 1_048_576,
  characters: 100_000,
  redirects: 2,
  milliseconds: 10_000,
};
const manual = () => new AppError("POLICY_NEEDS_MANUAL", 422);

export function allowedPolicyUrl(value: string, source: PolicySource) {
  const url = URL.parse(value);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.hostname !== source.host ||
    url.pathname.replace(/\/$/, "") !== source.path.replace(/\/$/, "")
  )
    throw manual();
  return url;
}

export function publicSourceAddress(address: string) {
  if (isIP(address) !== 4) return false;
  const [a, b, c] = address.split(".").map(Number);
  return (
    a !== 0 &&
    a !== 10 &&
    a !== 127 &&
    a < 224 &&
    !(a === 100 && b >= 64 && b < 128) &&
    !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b < 32) &&
    !(a === 192 && [0, 168].includes(b)) &&
    !(a === 192 && b === 88 && c === 99) &&
    !(a === 198 && [18, 19].includes(b)) &&
    !(a === 198 && b === 51 && c === 100) &&
    !(a === 203 && b === 0 && c === 113)
  );
}

function decodeText(raw: Buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    throw manual();
  }
}
function entity(match: string, body: string) {
  const named: Record<string, string> = {
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
  };
  if (Object.hasOwn(named, body)) return named[body];
  if (!body.startsWith("#")) return match;
  const hex = body[1] === "x";
  const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : match;
}
export function extractPolicyText(raw: Buffer, contentType: string) {
  if (!raw.length || raw.length > sourceLimits.bytes) throw manual();
  const type = contentType.split(";", 1)[0].trim().toLowerCase();
  if (!["text/plain", "text/html", "application/xhtml+xml"].includes(type))
    throw manual();
  let text = decodeText(raw);
  if (type !== "text/plain")
    text = text
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(
        /<(script|style|template|noscript|head|nav|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
        "",
      )
      .replace(
        /<\/(p|li|h[1-6]|tr|section|article|div)\s*>|<br\b[^>]*>/gi,
        "\n\n",
      )
      .replace(/<\/(td|th)\s*>/gi, " | ")
      .replace(/<[^>]*>/g, "")
      .replace(/&([a-z]+|#(?:\d+|x[\da-f]+));/gi, entity);
  if (
    text.length > sourceLimits.characters ||
    text.trim().length < 80 ||
    !/[\p{L}]{4,}/u.test(text) ||
    /^(?:\s*access denied|\s*enable javascript|\s*captcha)/i.test(text)
  )
    throw manual();
  return text.trim();
}

async function lookupPinned(host: string, signal: AbortSignal) {
  if (signal.aborted) throw manual();
  const addresses = await Promise.race([
    lookup(host, { family: 4, all: true, verbatim: true }),
    new Promise<never>((_, reject) =>
      signal.addEventListener("abort", () => reject(manual()), { once: true }),
    ),
  ]);
  if (
    !addresses.length ||
    addresses.some(({ address }) => !publicSourceAddress(address))
  )
    throw manual();
  return addresses[0].address;
}

type SourceResponse = { redirect: string } | { raw: Buffer; type: string };
function receive(
  url: URL,
  address: string,
  signal: AbortSignal,
): Promise<SourceResponse> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "GET",
        family: 4,
        agent: false,
        signal,
        headers: {
          Accept: "text/html, text/plain;q=0.9",
          "Accept-Encoding": "identity",
          "User-Agent": "HuaRun-Policy-Review/0.3",
        },
        lookup: (_hostname, _options, done) => done(null, address, 4),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (
          [301, 302, 303, 307, 308].includes(status) &&
          res.headers.location
        ) {
          res.destroy();
          resolve({ redirect: res.headers.location });
          return;
        }
        if (
          status !== 200 ||
          Number(res.headers["content-length"] ?? 0) > sourceLimits.bytes ||
          (res.headers["content-encoding"] &&
            res.headers["content-encoding"] !== "identity")
        ) {
          res.destroy();
          reject(manual());
          return;
        }
        const bytes: Buffer[] = [];
        let length = 0;
        res.on("data", (part: Buffer) => {
          length += part.length;
          if (length > sourceLimits.bytes) {
            res.destroy();
            reject(manual());
          } else bytes.push(part);
        });
        res.on("aborted", () => reject(manual()));
        res.on("error", () => reject(manual()));
        res.on("end", () => {
          if (!res.complete) reject(manual());
          else
            resolve({
              raw: Buffer.concat(bytes),
              type: String(res.headers["content-type"] ?? ""),
            });
        });
      },
    );
    req.on("error", () => reject(manual()));
    req.end();
  });
}

export async function fetchPolicySource(source: PolicySource) {
  const signal = AbortSignal.timeout(sourceLimits.milliseconds);
  let url = allowedPolicyUrl(source.url, source);
  for (let hop = 0; hop <= sourceLimits.redirects; hop++) {
    const address = await lookupPinned(url.hostname, signal).catch(() => {
      throw manual();
    });
    const response = await receive(url, address, signal);
    if ("raw" in response)
      return {
        text: extractPolicyText(response.raw, response.type),
        raw: response.raw,
        url: url.href,
        representation: "extracted-text" as const,
      };
    url = allowedPolicyUrl(new URL(response.redirect, url).href, source);
  }
  throw manual();
}
