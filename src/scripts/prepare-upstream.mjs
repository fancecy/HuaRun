import fs from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { baseline, hash, root, verifyBaseline } from "./verify-baseline.mjs";
const identity = verifyBaseline();
const out = path.join(root, "src/server/generated");
fs.mkdirSync(out, { recursive: true });
const read = (n) =>
  fs.readFileSync(path.join(baseline, "source/js", n), "utf8");
let codeSha = process.env.VERCEL_GIT_COMMIT_SHA ?? "";
if (!/^[a-f0-9]{40}$/.test(codeSha)) {
  try {
    codeSha = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    codeSha = "unavailable";
  }
}
if (process.env.VERCEL === "1" && !/^[a-f0-9]{40}$/.test(codeSha))
  throw new Error("BUILD_COMMIT_IDENTITY_MISSING");
const adapterRoot = path.join(root, "src/server/adapters");
const adapterManifest = fs
  .readdirSync(adapterRoot)
  .filter((file) => file.endsWith(".ts"))
  .sort()
  .map((file) => [file, hash(fs.readFileSync(path.join(adapterRoot, file)))]);
const ruleArtifactHashes = {
  engine_sha256: hash(read("engine.js")),
  adapter_sha256: hash(JSON.stringify(adapterManifest)),
};
fs.writeFileSync(
  path.join(out, "build-info.js"),
  `export const baselineIdentity = ${JSON.stringify(identity)};\nexport const codeSha = ${JSON.stringify(codeSha)};\nexport const buildNode = ${JSON.stringify(process.version)};\nexport const ruleArtifactHashes = ${JSON.stringify(ruleArtifactHashes)};\n`,
);
const notice =
  "// Generated from fixed run-abroad; never edit. MIT (c) 2026 run-abroad contributors.\n";
fs.writeFileSync(
  path.join(out, "main.js"),
  notice +
    read("data.js") +
    "\n" +
    read("engine.js") +
    "\nexport {PATHWAYS,DEG,ENG,FRA,STUDY_LOC,SKILLS,GOALS,LANGS,TYPE_LABEL,REGION_OF,REGION_LABEL,EXCLUDES,DEVELOPED,EU_MEMBERS,MONTHLY_INCOME_BANDS,INCOME_SOURCE_LOCATIONS,checkPathway,matchAll,bottlenecks,leadsToPR,validatePathways};\n",
);
fs.writeFileSync(
  path.join(out, "catalogue.js"),
  notice +
    read("student-data.js") +
    "\n" +
    read("hk-data.js") +
    "\n" +
    read("student-guides.js") +
    "\nexport {STUDENT_PATHWAYS,STUDENT_QUESTIONS,HK_SCHEMES,HK_QUESTIONS,HK_UNCERTAIN,STUDENT_SPECIALS,STUDENT_DOCUMENT_DETAILS,STUDENT_TIMELINE_DETAILS,STUDENT_GUIDES};\n",
);
// Copy only the pure evaluator sections from the verified browser scripts.
function extract(file, first, after) {
  const script = read(file);
  const start = script.indexOf(first);
  const end = script.indexOf(after, start + first.length);
  if (start < 0 || end < 0 || script.indexOf(first, start + first.length) >= 0)
    throw new Error(`BASELINE_EVALUATOR_BOUNDARY_MISMATCH: ${file}`);
  return script.slice(start, end);
}
fs.writeFileSync(
  path.join(out, "student-evaluator.js"),
  notice +
    extract(
      "student.js",
      "function evalStudentBranch(",
      "const STUDENT_STATUS",
    ) +
    extract(
      "student.js",
      "function scoreStudentResult(",
      "function renderStudentResults(",
    ) +
    "\nexport {evaluateStudentPathway, scoreStudentResult};\n",
);
fs.writeFileSync(
  path.join(out, "hk-evaluator.js"),
  notice +
    'import {HK_SCHEMES} from "./catalogue.js";\n' +
    extract("hk.js", "function onEligibleList(", "const STATUS_LABEL") +
    "\nexport {evalScheme, evaluate as evaluateHkSchemes};\n",
);
console.log(
  "Verified baseline and generated static ESM adapters (24 source files unchanged).",
);

const manifest = JSON.parse(
  fs.readFileSync(path.join(baseline, "baseline.json"), "utf8"),
);
fs.writeFileSync(
  path.join(out, "source-provenance.js"),
  notice +
    "export const sourceProvenance=" +
    JSON.stringify(
      Object.fromEntries(
        manifest.files.map((f) => [
          f.path,
          {
            source_file: f.path,
            source_blob: f.git_blob,
            source_sha256: f.sha256,
            baseline_commit: manifest.commit,
          },
        ]),
      ),
      "",
      2,
    ) +
    ";\n",
);
