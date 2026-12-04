import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
let candidate = path.dirname(fileURLToPath(import.meta.url));
for (
  let depth = 0;
  depth < 8 && !fs.existsSync(path.join(candidate, "baselines"));
  depth++
)
  candidate = path.dirname(candidate);
export const root = candidate;
export const commit = "29ce96e5cbf0f702e697bf7381fd7d3244fd7194";
export const baseline = path.join(root, "baselines/run-abroad", commit);
export const hash = (v) => crypto.createHash("sha256").update(v).digest("hex");
export function verifyBaseline() {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(baseline, "baseline.json"), "utf8"),
  );
  if (manifest.commit !== commit || manifest.files.length !== 24)
    throw new Error("BASELINE_MANIFEST_INVALID");
  for (const f of manifest.files)
    if (
      hash(fs.readFileSync(path.join(baseline, "source", f.path))) !== f.sha256
    )
      throw new Error("BASELINE_HASH_MISMATCH: " + f.path);
  for (const [name, key] of [
    ["source.tar.gz", "source_archive_sha256"],
    ["repository.bundle", "git_bundle_sha256"],
  ])
    if (hash(fs.readFileSync(path.join(baseline, name))) !== manifest[key])
      throw new Error("BASELINE_ARCHIVE_MISMATCH");
  const walk = (dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((d) =>
        d.isDirectory()
          ? walk(path.join(dir, d.name))
          : [
              path.relative(
                path.join(baseline, "source"),
                path.join(dir, d.name),
              ),
            ],
      );
  if (
    JSON.stringify(walk(path.join(baseline, "source")).sort()) !==
    JSON.stringify(manifest.files.map((f) => f.path).sort())
  )
    throw new Error("BASELINE_TREE_MISMATCH");
  return {
    commit,
    hash: hash(fs.readFileSync(path.join(baseline, "baseline.json"))),
    files: 24,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(verifyBaseline()));
