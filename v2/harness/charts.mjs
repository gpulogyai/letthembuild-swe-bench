// node v2/harness/charts.mjs
// Draws the held-out charts from v2/data/results.csv into charts/, a light and a dark file each. Every setup ran
// twice; a model's figure is the mean of its two runs. Static SVG: GitHub shows images without scripts or web fonts.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const rows = readFileSync(join(ROOT, "v2/data/results.csv"), "utf8").trim().split("\n").slice(1).map((l) => {
  const [setup, id, tokens, resolved] = l.split(",");
  return { setup, id, tokens: +tokens, resolved: resolved === "true" };
});

const THEMES = {
  light: { bg: "#ffffff", fg: "#15181d", muted: "#59606b", rule: "#dde1e7", claude: "#e0773c", codex: "#10a37f", gemini: "#3aa7e6", grok: "#111111" },
  dark: { bg: "#1a1d22", fg: "#eceef1", muted: "#a9b0ba", rule: "#2c3138", claude: "#d96f32", codex: "#12a07c", gemini: "#3399d6", grok: "#e8e8e8" },
};
// Each model's own CLI, then LetThemBuild with that model and the brief LetThemBuild ships (v2/PREREGISTRATION.md,
// Changes).
const MODELS = [
  { family: "claude", cli: "claude-code", cliName: "Claude Code", ltb: [["letthembuild-claude", "LTB · Claude*"]] },
  { family: "codex", cli: "codex", cliName: "Codex CLI", ltb: [["letthembuild-codex", "LTB · Codex*"]] },
  // Gemini and Grok ran once, as pre-registered: no brief settled afterwards and no two-seat room.
  { family: "gemini", cli: "antigravity", cliName: "Antigravity CLI", ltb: [["letthembuild-gemini", "LTB · Gemini"]] },
  { family: "grok", cli: "grok", cliName: "Grok CLI", ltb: [["letthembuild-grok", "LTB · Grok"]] },
];
const SANS = "-apple-system, 'Segoe UI', 'Instrument Sans', system-ui, sans-serif";
const MONO = "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const M = (n) => `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M`;
const pct = (a, b) => { const d = Math.round((a / b - 1) * 100); return d === 0 ? "level" : `${d > 0 ? "+" : "−"}${Math.abs(d)}%`; };
const runs = (setup) => [setup, `${setup}-run2`].map((s) => rows.filter((r) => r.setup === s));
// A run without a token count is a failed run, as pre-registered: unsolved, and left out of its issue's token mean.
const solved = (setup) => runs(setup).map((rs) => rs.filter((r) => r.resolved && r.tokens > 0).length);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const issueTokens = (setup) => { const [a, b] = runs(setup); return new Map(a.map((r) => { const o = b.find((x) => x.id === r.id); const ok = [r, o].filter((x) => x && x.tokens > 0); return [r.id, ok.length ? mean(ok.map((x) => x.tokens)) : 0]; })); };
const meanTokens = (setup) => [...issueTokens(setup).values()].reduce((t, v) => t + v, 0);
// A CLI against a seat, as verdict.mjs compares them: an issue where either side has no counted run is left out of
// the token totals on both sides.
const paired = (cli, seat) => { const a = issueTokens(cli), b = issueTokens(seat), both = [...a.keys()].filter((id) => a.get(id) > 0 && b.get(id) > 0);
  return { n: both.length, a: both.reduce((t, id) => t + a.get(id), 0), b: both.reduce((t, id) => t + b.get(id), 0) }; };

// Rows of single bars in pairs: a model's own CLI (the family colour, lightened) above LetThemBuild with that model
// (the family colour, solid), a value label after each bar, and a dashed line between models.
function chart({ bars, max, step, tickFmt, note, legend, left = 132, right = 190 }, t) {
  const notes = [].concat(note);
  const W = 820, rowH = 40, barH = 22, top = 52, axisY = top + bars.length * rowH + 4, H = axisY + 30 + 26 + (notes.length - 1) * 18;
  const x = (v) => left + (v / max) * (W - left - right);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" role="img">`, `<rect width="${W}" height="${H}" rx="14" fill="${t.bg}"/>`];
  out.push(`<rect x="20" y="16" width="14" height="14" rx="3" fill="${t.muted}" fill-opacity="0.4"/><text x="42" y="28" font-family="${SANS}" font-size="14" fill="${t.muted}">the model's own CLI</text>`);
  out.push(`<rect x="210" y="16" width="14" height="14" rx="3" fill="${t.muted}"/><text x="232" y="28" font-family="${SANS}" font-size="14" fill="${t.muted}">${esc(legend ?? "LetThemBuild, that model as its one seat")}</text>`);
  for (let v = 0; v <= max + 1e-9; v += step) {
    out.push(`<line x1="${x(v)}" x2="${x(v)}" y1="${top}" y2="${axisY}" stroke="${t.rule}"/>`);
    out.push(`<text x="${x(v)}" y="${axisY + 18}" text-anchor="middle" font-family="${MONO}" font-size="12" fill="${t.muted}">${tickFmt(v)}</text>`);
  }
  for (let i = 1; i < bars.length; i++) if (bars[i].family !== bars[i - 1].family) out.push(`<line x1="0" x2="${W}" y1="${top + i * rowH}" y2="${top + i * rowH}" stroke="${t.rule}" stroke-dasharray="3 4"/>`);
  bars.forEach((b, i) => {
    const y = top + i * rowH + (rowH - barH) / 2, w = Math.max(1, x(b.v) - x(0)), op = b.own ? ' fill-opacity="0.4"' : "";
    out.push(`<text x="${left - 12}" y="${y + barH / 2 + 5}" text-anchor="end" font-family="${SANS}" font-size="13.5" fill="${t.fg}">${esc(b.name)}</text>`);
    // Rounded at the data end only, as one shape so a lightened bar has no darker overlap. A room's bar is split by
    // seat, each part in its seat's colour, with a 2px gap between them.
    if (b.parts) {
      let at = 0;
      b.parts.forEach((p, k) => {
        const x0 = x(at) + (k ? 1 : 0), x1 = x(at + p.v) - (k < b.parts.length - 1 ? 1 : 0); at += p.v;
        out.push(k === b.parts.length - 1 ? `<path d="M${x0},${y}H${x1 - 4}a4,4 0 0 1 4,4V${y + barH - 4}a4,4 0 0 1 -4,4H${x0}Z" fill="${t[p.family]}"/>` : `<rect x="${x0}" y="${y}" width="${x1 - x0}" height="${barH}" fill="${t[p.family]}"/>`);
      });
    } else out.push(`<path d="M${x(0)},${y}H${x(0) + w - 4}a4,4 0 0 1 4,4V${y + barH - 4}a4,4 0 0 1 -4,4H${x(0)}Z" fill="${t[b.family]}"${op}/>`);
    out.push(`<text x="${x(b.v) + 8}" y="${y + barH / 2 + 4.5}" font-family="${MONO}" font-size="12.5" fill="${t.fg}"${b.own ? "" : ' font-weight="600"'}>${esc(b.label)}</text>`);
  });
  notes.forEach((n, i) => out.push(`<text x="20" y="${H - 14 - (notes.length - 1 - i) * 18}" font-family="${SANS}" font-size="12.5" fill="${t.muted}">${esc(n)}</text>`));
  out.push("</svg>");
  return out.join("\n");
}

// Two-seat rooms, added after the pre-registered run: the lead, then the reviewer (v2/PREREGISTRATION.md, Changes).
// Each seat's tokens come from the room's per-turn usage lines (usage.jsonl).
const ROOMS = [
  { family: "claude", key: "letthembuild-claude-codex-review", name: "Claude writes, Codex reviews", seats: [["claude", "claude"], ["codex", "chatgpt"]] },
  { family: "codex", key: "letthembuild-codex-claude-review", name: "Codex writes, Claude reviews", seats: [["codex", "chatgpt"], ["claude", "claude"]] },
];
const ids = readFileSync(join(ROOT, "v2/data/tasks.txt"), "utf8").trim().split("\n");
const seatTokens = (setup, provider) => mean([setup, `${setup}-run2`].map((s) => ids.reduce((t, id) => t + readFileSync(join(ROOT, "v2/data/runs", s, id, "usage.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((u) => u.kind === "cli-turn" && u.provider === provider).reduce((a, u) => a + u.tokens, 0), 0)));

const charts = {
  "heldout-50-tokens": {
    bars: MODELS.flatMap((m) => {
      const p = paired(m.cli, m.ltb[0][0]), a = p.a, one = p.b, room = ROOMS.find((r) => r.family === m.family), on = p.n < ids.length ? `, ${p.n} issues†` : "";
      const out = [{ name: m.cliName, family: m.family, own: true, v: 100, label: M(a) + on },
        { name: m.ltb[0][1], family: m.family, v: (one / a) * 100, label: `${M(one)}  (${pct(one, a)})` }];
      if (!room) return out;
      const whole = meanTokens(m.cli), parts = room.seats.map(([family, provider]) => ({ family, v: (seatTokens(room.key, provider) / whole) * 100 })), b = meanTokens(room.key);
      return [...out, { name: room.name, family: m.family, parts, v: (b / whole) * 100, label: `${M(b)}  (${pct(b, whole)})` }];
    }),
    max: 200, step: 50, tickFmt: (v) => `${v}%`, left: 222, legend: "LetThemBuild: one seat, or one model writing and another reviewing",
    note: ["Tokens, mean of two runs, relative to the writer's own CLI; two-seat bars split by seat. * Brief settled after the pre-registered run.",
      "Gemini and Grok are the pre-registered runs. † Four issues have no counted Gemini seat run and are left out on both sides."],
  },
  "heldout-50-solved": {
    bars: MODELS.flatMap((m) => { const room = ROOMS.find((r) => r.family === m.family);
      return [[m.cli, m.cliName, true], [m.ltb[0][0], m.ltb[0][1], false], ...(room ? [[room.key, room.name, false]] : [])].map(([key, name, own]) => {
        const s = solved(key); return { name, family: m.family, own, v: mean(s), label: `${s[0]} and ${s[1]} of 50` };
      }); }),
    max: 50, step: 10, tickFmt: (v) => String(v), left: 222, legend: "LetThemBuild: one seat, or one model writing and another reviewing",
    note: ["Solved out of 50 in each run, official SWE-bench harness; bar length is the mean. * Brief settled after the pre-registered run.",
      "Gemini and Grok are the pre-registered runs; a seat run that failed without a token count is counted unsolved."],
  },
};

mkdirSync(join(ROOT, "charts"), { recursive: true });
for (const [name, spec] of Object.entries(charts)) for (const [theme, t] of Object.entries(THEMES)) writeFileSync(join(ROOT, "charts", `${name}-${theme}.svg`), chart(spec, t) + "\n");
console.log(`${Object.keys(charts).length * 2} charts written to charts/`);
