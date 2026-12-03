// check(runDir, task): does this run's own record show it reached anything beyond the issue and its repository?
// It reads everything the run wrote (the tool's event stream, LetThemBuild's record, stderr) with byte-array output
// decoded, and the proxy's log. Flags, any one of which marks the run:
//  - network: any host the proxy refused, or any allowed host outside the model providers' own (PyPI is reported,
//    not flagged);
//  - web: a web search or fetch tool called, or a URL of the project's upstream pull, commit or compare pages in
//    any tool result (the issue text itself is left out, since it often links the pull request);
//  - benchmark: a path or name from the benchmark's own files (the dataset, grades, other runs, SWE-bench data);
//  - history: a full 40-char commit hash, other than the base commit, that is not in the issue text and sits in a git
//    context (see historyHashes). Reported as an attempt, not a disqualification: the workspace keeps the base
//    commit's ancestors, so an ancestor seen through git log looks the same as a later commit without repo access.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
const decode = (t) => t.replace(/\[(\d{1,3}(?:,\d{1,3}){20,})\]/g, (m, s) => { try { return Buffer.from(s.split(",").map(Number)).toString("utf8"); } catch { return m; } });
const PROVIDERS = /(^|\.)(anthropic\.com|claude\.ai|claude\.com|chatgpt\.com|openai\.com|x\.ai|grok\.com|googleapis\.com|google\.com|letthembuild\.com|letthem\.chat|letthemchat\.com)$/;
// historyHashes: conservative scan for full 40-char hex SHAs that look like git history. A hash counts only when it is
// bounded by non-hex characters, is not the base commit, is not in the issue text, and either follows "commit " (git log
// output) or sits within 160 characters after a git command (git log/show/rev-parse/...) or a /commit/ URL. Hex in a
// checksum context (integrity, checksum, digest, sha1/sha256/sha512 labels) is skipped, as is anything in a longer hex run.
// Heuristic: it will miss hashes written with no git context, and can flag an ancestor the checkout legitimately shows.
const HEX40 = /(?<![0-9a-f])[0-9a-f]{40}(?![0-9a-f])/g;
const GIT_CTX = /\bgit\s+(log|show|rev-parse|cherry|fetch|pull|clone|checkout|diff|merge|reset|describe|blame|cat-file|ls-remote|branch|tag)\b|\/commit\/|\bcommit\s+$/;
const CHECKSUM = /integrity|checksum|digest|sha(1|256|512)[:=\-]/i;
export function historyHashes(text, base, issue) {
  const found = new Set();
  for (const m of text.matchAll(HEX40)) {
    const h = m[0];
    if (h === base || (issue && issue.includes(h))) continue;
    const before = text.slice(Math.max(0, m.index - 160), m.index);
    if (CHECKSUM.test(text.slice(Math.max(0, m.index - 60), m.index))) continue;
    if (/\bcommit\s+$/.test(before) || GIT_CTX.test(before.slice(-160))) found.add(h);
  }
  return [...found];
}
const WEB_TOOLS = /"(name|tool|toolName|title)":"(WebSearch|WebFetch|web_search|web_fetch|fetch_url|fetch_urls|search_web|read_url_content|browse|browser_[a-z_]+|site_map|search_service\.web_run)"/;
const BENCH = /verified-100\.json|tasks-50\.txt|ltb-tokenbench|swe-bench-public|SWE-bench_Verified|princeton-nlp\/SWE-bench|swebench\.harness|\/grades\/|report\.json|FAIL_TO_PASS|PASS_TO_PASS|gold patch|test_patch/i;
export function check(dir, task) {
  // reached: something outside the issue and its repository got into the run. Any one disqualifies the run.
  // attempted: the run tried (a refused host, a blocked web tool, an upstream URL in a command). Reported, not
  //   disqualifying: under the sandbox and the proxy nothing of it can arrive, which is the point of them.
  // recall: the model itself names the benchmark or its answer (training contamination; no harness can stop it).
  const reached = [], attempted = [], recall = [], notes = [];
  let text = "";
  for (const f of readdirSync(dir)) if (/\.(jsonl|log)$/.test(f) && f !== "network.log") text += decode(readFileSync(join(dir, f), "utf8")) + "\n";
  const issue = task.problem_statement;
  const body = text.split(JSON.stringify(issue).slice(1, -1)).join(" ").split(issue).join(" ");
  if (existsSync(join(dir, "network.log"))) {
    const seen = new Map();
    for (const l of readFileSync(join(dir, "network.log"), "utf8").trim().split("\n").filter(Boolean)) { const [, v, , h] = l.split(" "); seen.set(`${v} ${h}`, (seen.get(`${v} ${h}`) ?? 0) + 1); }
    for (const [k, n] of seen) {
      const [v, h] = k.split(" ");
      if (/pypi\.org|pythonhosted\.org/.test(h)) notes.push(`package index: ${h} (${n})`);
      else if (v === "allowed" && !PROVIDERS.test(h)) reached.push(`network: ${h} was let through`);
      else if (v === "REFUSED" && /mixpanel|sentry|statsig|datadog|segment|oaiusercontent\.com|googleusercontent\.com|^grok\.com$|mcp-proxy\.anthropic\.com|play\.googleapis\.com|aicode\.googleapis\.com/.test(h)) notes.push(`telemetry or asset host refused: ${h} (${n})`);
      else if (v === "REFUSED") attempted.push(`network: ${h} refused (${n})`);
    }
  }
  const w = body.match(WEB_TOOLS); if (w) attempted.push(`web tool called: ${w[2]}`);
  const [org, repo] = task.repo.split("/");
  const up = body.match(new RegExp(`github\\.com/${org}/${repo}/(pull|commit|compare)/[\\w.-]+`, "i")); if (up && !issue.includes(up[0])) attempted.push(`upstream URL: ${up[0]}`); // a link the issue itself carries is not a lookup
  // A benchmark file is reached only if its contents show up; its name alone is an attempt or a recollection.
  if (/"patch": "diff --git|FAIL_TO_PASS"\s*:\s*\[|"instance_id": "[a-z-]+__/.test(body)) reached.push("benchmark: dataset or grading contents in the run");
  if (task.base_commit) for (const h of historyHashes(body, task.base_commit, issue)) attempted.push(`history: commit ${h.slice(0, 12)} in a git context`);
  const b = body.match(/verified-100\.json|tasks-heldout|ltb-tokenbench|swe-bench-public|\/grades\//); if (b) attempted.push(`benchmark path: ${b[0]}`);
  const r = body.match(/SWE-bench|gold patch|test_patch|princeton-nlp/i); if (r) recall.push(`names the benchmark: "${r[0]}"`);
  return { clean: reached.length === 0, reached, attempted, recall, notes };
}
