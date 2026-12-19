// The simulation harness: plays AI vs AI games and summarizes them.
//
//   pnpm simulate --games 64 --level advanced
//   pnpm simulate --games 32 --level champion --style balanced,defensive --a like.slate=1
//   pnpm simulate --summarize sims/one.jsonl sims/two.jsonl
//
// Options (defaults in brackets):
//   --games N        games to play [32]
//   --level L        random, novice, easy, medium, hard, advanced,
//                    expert or champion, for both sides [medium]
//   --mode M         game mode: standard, endless, strike, elite or
//                    survival (see MODES in src/rules.js) [standard]
//   --style S        a style, a comma list, or "all" [all]. Each style plays
//                    two games in turn (one with A as Red, one as Black), both
//                    sides the same style unless --a / --b say otherwise.
//   --a SPEC         side A's changes from the defaults, e.g.
//   --b SPEC           "like.granite=2,value.fallen=6" or "style=aggressive,level=advanced"
//                    (keys: level, style, like.<piece>, value.<piece>, and
//                    depth / margin / blunder to override the level's; pieces:
//                    basalt, fallen, slate, granite, marble). A plays Red in
//                    even-numbered games and Black in odd ones.
//   --cap N          stop a game unfinished after N turns [800]
//   --seed N         game i is played with seed N + i, so a run can be
//                    repeated exactly [1]
//   --workers N      games played at once [CPU cores - 1]
//   --out FILE       where to save the games, one JSON line each
//                    [sims/<level>-<date>.jsonl]
//   --summarize      read saved .jsonl files (the remaining arguments) and
//                    print their summary instead of playing
//
// Each saved game has its settings, seed, result, how it ended, its length,
// the pieces left and every turn in move notation, so it can be analyzed
// further or copied into a replay file.

import { parseArgs } from "node:util";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { mkdirSync, createWriteStream, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { STYLES } from "../src/ai.js";
import { MODES } from "../src/rules.js";
import { playGame, defaultSide, applySpec, startingPieces } from "./sim/game.mjs";

if (!isMainThread) {
  // A worker: plays the games it's sent, one at a time
  parentPort.on("message", (job) => parentPort.postMessage(gameFor(workerData, job)));
} else {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}

// Game `job` of the run: which colour A plays, the styles, the seed
function gameFor(options, job) {
  const style = options.styles[Math.floor(job / 2) % options.styles.length];
  const a = applySpec(defaultSide(options.level, style), options.a);
  const b = applySpec(defaultSide(options.level, style), options.b);
  const aColor = job % 2 === 0 ? "red" : "black";
  const [red, black] = aColor === "red" ? [a, b] : [b, a];
  return {
    game: job + 1,
    aColor,
    a: options.a,
    b: options.b,
    ...playGame({ seed: options.seed + job, red, black, cap: options.cap, mode: options.mode }),
  };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      games: { type: "string", default: "32" },
      level: { type: "string", default: "medium" },
      mode: { type: "string", default: "standard" },
      style: { type: "string", default: "all" },
      a: { type: "string", default: "" },
      b: { type: "string", default: "" },
      cap: { type: "string", default: "800" },
      seed: { type: "string", default: "1" },
      workers: { type: "string", default: String(Math.max(1, availableParallelism() - 1)) },
      out: { type: "string" },
      summarize: { type: "boolean", default: false },
    },
  });

  if (values.summarize) {
    if (positionals.length === 0) throw new Error("--summarize needs .jsonl files to read");
    const records = positionals.flatMap((file) =>
      readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
    );
    console.log(summary(records));
    return;
  }

  const number = (name) => {
    const n = Number(values[name]);
    if (!Number.isInteger(n) || n < (name === "seed" ? 0 : 1)) {
      throw new Error(`--${name} must be a whole number${name === "seed" ? "" : " above 0"}`);
    }
    return n;
  };
  if (!Object.hasOwn(MODES, values.mode)) {
    throw new Error(`unknown mode "${values.mode}" (${Object.keys(MODES).join(", ")})`);
  }
  const options = {
    level: values.level,
    mode: values.mode,
    styles: values.style === "all" ? Object.keys(STYLES) : values.style.split(",").map((s) => s.trim()),
    a: values.a,
    b: values.b,
    cap: number("cap"),
    seed: number("seed"),
  };
  // Check the settings before starting any workers
  for (const style of options.styles) {
    applySpec(defaultSide("medium", "balanced"), `level=${options.level},style=${style}`);
  }
  applySpec(defaultSide(options.level, options.styles[0]), options.a);
  applySpec(defaultSide(options.level, options.styles[0]), options.b);

  const games = number("games");
  const out = values.out ?? `sims/${options.level}-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.jsonl`;
  mkdirSync(dirname(out), { recursive: true });
  const file = createWriteStream(out);
  const workerCount = Math.min(number("workers"), games);
  console.error(
    `Playing ${games} ${options.level} ${options.mode} games (styles: ${options.styles.join(", ")}; ` +
      `A: ${options.a || "defaults"}; B: ${options.b || "defaults"}; cap ${options.cap}; ` +
      `seeds ${options.seed}-${options.seed + games - 1}) on ${workerCount} workers, saving to ${out}`
  );

  const records = [];
  const started = Date.now();
  let next = 0;
  await new Promise((resolve, reject) => {
    let running = workerCount;
    for (let w = 0; w < workerCount; w++) {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: options });
      const send = () => {
        if (next < games) worker.postMessage(next++);
        else {
          worker.terminate();
          if (--running === 0) resolve();
        }
      };
      worker.on("message", (record) => {
        records.push(record);
        file.write(JSON.stringify(record) + "\n");
        // Progress: rewritten in place in a terminal, else every tenth of the run
        const seconds = Math.round((Date.now() - started) / 1000);
        const progress = `${records.length} of ${games} games done (${seconds}s)`;
        if (process.stderr.isTTY) process.stderr.write(`\r${progress}`);
        else if (records.length % Math.ceil(games / 10) === 0 || records.length === games) {
          process.stderr.write(`${progress}\n`);
        }
        send();
      });
      worker.on("error", reject);
      send();
    }
  });
  await new Promise((resolve) => file.end(resolve));
  if (process.stderr.isTTY) process.stderr.write("\n");
  console.log(summary(records));
}

/* SUMMARY */

const pct = (n, total) => (total ? `${((100 * n) / total).toFixed(1)}%` : "-");
const median = (numbers) => {
  const sorted = [...numbers].sort((x, y) => x - y);
  const mid = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const average = (numbers) => numbers.reduce((s, n) => s + n, 0) / numbers.length;
const fixed = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// Wins, losses and draws for `color` (a fixed colour or each game's A side)
function record(records, colorOf) {
  let won = 0;
  let lost = 0;
  let drawn = 0;
  for (const r of records) {
    if (r.result === "draw") drawn++;
    else if (r.result === colorOf(r)) won++;
    else if (r.result !== "unfinished") lost++;
  }
  const finished = won + lost + drawn;
  const score = finished ? ((won + drawn / 2) / finished).toFixed(2) : "-";
  return `${won}-${lost}-${drawn} (score ${score})`;
}

// The piece that won a game by shattering the Marble: the last turn's piece,
// or "crush" for a falling Basalt crushing it
const finisher = (turn) => (turn.includes("^") ? "crush" : turn.split(" ")[0]);

// Per-game averages for one side (A or B) across the games
function sideStats(records, colorOf) {
  const moves = { B: 0, "B!": 0, S: 0, G: 0, M: 0 };
  let falls = 0;
  let stenskreds = 0;
  let marbleCaptures = 0;
  const lost = { B: 0, S: 0, G: 0 };
  for (const r of records) {
    const parity = colorOf(r) === "red" ? 0 : 1;
    r.turns.forEach((turn, i) => {
      if (i % 2 !== parity) return;
      const piece = turn.split(" ")[0];
      moves[piece]++;
      falls += (turn.match(/[!^][A-I]/g) ?? []).length;
      stenskreds += (turn.match(/~/g) ?? []).length;
      if (piece === "M" && turn.includes("x")) marbleCaptures++;
    });
    const left = r.left[colorOf(r)];
    const start = startingPieces(r.mode)[colorOf(r)];
    for (const kind of Object.keys(lost)) lost[kind] += start[kind] - left[kind];
  }
  const n = records.length;
  const totalMoves = Object.values(moves).reduce((s, m) => s + m, 0);
  return [
    `moves by piece: ${Object.entries(moves).map(([p, m]) => `${p} ${pct(m, totalMoves)}`).join(", ")}`,
    `per game: lost Basalts ${fixed(lost.B / n)}, Slates ${fixed(lost.S / n)}, ` +
      `Granites ${fixed(lost.G / n)}; falls ${fixed(falls / n)}; Stenskreds ${fixed(stenskreds / n)}; ` +
      `Marble captures ${fixed(marbleCaptures / n)}`,
  ];
}

// How the games ended, their length, and each side's play
function block(records) {
  const n = records.length;
  const count = (test) => records.filter(test).length;
  const lengths = records.map((r) => r.length);
  const cap = Math.max(...records.map((r) => r.cap));
  const lines = [
    `Games ${n}: A ${record(records, (r) => r.aColor)}; ` +
      `Red ${record(records, () => "red")}; unfinished ${count((r) => r.result === "unfinished")}`,
    `Ended: shattered ${pct(count((r) => r.how === "shattered"), n)}, ` +
      `on pieces ${pct(count((r) => r.how === "on pieces"), n)}, ` +
      `draw ${pct(count((r) => r.how === "draw"), n)}, ` +
      `no moves ${pct(count((r) => r.how === "no moves"), n)}, ` +
      `unfinished at ${cap} ${pct(count((r) => r.how === "unfinished"), n)}`,
    `Length: median ${fixed(median(lengths))}, average ${fixed(average(lengths))}, ` +
      `under 400 turns ${pct(count((r) => r.length < 400), n)}`,
  ];
  // Survival: Red's score (see src/score.js)
  const scored = records.filter((r) => r.score);
  if (scored.length) {
    const totals = scored.map((r) => r.score.total);
    const taken = scored.map((r) => r.score.pieces);
    lines.push(
      `Survival score: median ${fixed(median(totals))}, average ${fixed(average(totals))}, ` +
        `best ${Math.max(...totals)}; pieces taken: average ${fixed(average(taken))}, most ${Math.max(...taken)}`
    );
  }
  const called = records.filter((r) => r.reason);
  if (called.length) {
    const reasons = {};
    for (const r of called) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
    lines.push(
      `Called games: ${Object.entries(reasons).map(([why, k]) => `${why} ${k}`).join(", ")} ` +
        `(${count((r) => r.how === "on pieces")} won on pieces)`
    );
  }
  const shattered = records.filter((r) => r.how === "shattered");
  if (shattered.length) {
    const by = {};
    for (const r of shattered) {
      const piece = finisher(r.turns[r.turns.length - 1]);
      by[piece] = (by[piece] ?? 0) + 1;
    }
    const order = Object.entries(by).sort((x, y) => y[1] - x[1]);
    lines.push(`Shattered by: ${order.map(([piece, k]) => `${piece} ${k}`).join(", ")}`);
  }
  const other = (r) => (r.aColor === "red" ? "black" : "red");
  lines.push(...sideStats(records, (r) => r.aColor).map((l) => `A ${l}`));
  lines.push(...sideStats(records, other).map((l) => `B ${l}`));
  return lines;
}

// The run's summary: all games, then each level and style matchup
function summary(records) {
  records = [...records].sort((x, y) => x.seed - y.seed);
  const describe = (spec) => spec || "defaults";
  const specs = [...new Set(records.map((r) => `A: ${describe(r.a)}; B: ${describe(r.b)}`))];
  const modes = [...new Set(records.map((r) => r.mode ?? "standard"))];
  const out = [`Summary (mode ${modes.join(", ")}; ${specs.join(" | ")}; score = wins + half of draws, over finished games)`, ""];
  out.push("All games", ...block(records).map((l) => `  ${l}`));

  const groups = new Map();
  for (const r of records) {
    const [aSide, bSide] = r.aColor === "red" ? [r.red, r.black] : [r.black, r.red];
    // A level with any margin/blunder override, e.g. "hard (margin 1.5)"
    const levelOf = (side) => {
      const changes = ["depth", "margin", "blunder"].filter((k) => side[k] !== undefined).map((k) => `${k} ${side[k]}`);
      return changes.length ? `${side.level} (${changes.join(", ")})` : side.level;
    };
    const key =
      aSide.style === bSide.style && levelOf(aSide) === levelOf(bSide)
        ? `${levelOf(aSide)}, ${aSide.style}`
        : `A ${levelOf(aSide)} ${aSide.style} vs B ${levelOf(bSide)} ${bSide.style}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  if (groups.size > 1) {
    for (const [key, group] of groups) {
      out.push("", key, ...block(group).map((l) => `  ${l}`));
    }
  }
  return out.join("\n");
}
