// Checks that the rules and the AI still play as they did, against results
// saved in scripts/test-snapshot.json:
//   - every replay file in replays/ is played through the rules: how far it
//     gets (and why it stops), the result, and the final position
//   - a few short seeded AI vs AI games, in each game mode: every turn
//   - a few rules checked directly (rule checks below)
// A change that alters play fails here and names the first difference. If
// the change was intended (a rule or AI change), save the new results with
//   pnpm test --update
// Run with: pnpm test (which also runs pnpm check-guide)

import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { replayMoves, replayMode, rowName } from "../src/replay.js";
import { newGame, applyMove, gameResult, RESULT, DRAW_AFTER } from "../src/rules.js";
import { playGame, defaultSide } from "./sim/game.mjs";
import { survivalScore } from "../src/score.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const snapshotFile = join(root, "scripts", "test-snapshot.json");
const update = process.argv.includes("--update");

// Every .txt file under replays/, sorted
const replayFiles = (dir) =>
  readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return replayFiles(path);
      return name.endsWith(".txt") ? [path] : [];
    });

const RESULT_NAME = {
  [RESULT.playing]: "playing",
  [RESULT.redWins]: "red",
  [RESULT.blackWins]: "black",
  [RESULT.draw]: "draw",
};

// How a replay file plays: turns played, why it stopped, and where it ended.
// Played in the mode the file names ("// Mode: Survival"), else Standard.
function playReplay(path) {
  const text = readFileSync(path, "utf8");
  const mode = replayMode(text) ?? "standard";
  const { moves, turns, error } = replayMoves(text, mode);
  let state = newGame(mode);
  for (const move of moves) state = applyMove(state, move);
  return {
    turns,
    error,
    result: RESULT_NAME[gameResult(state)],
    // One character a square (piece 10 written as "a"), a row at a time
    position: state.board.map((row) => row.map((p) => p.toString(11)).join("")).join("/"),
  };
}

// Short AI games across the levels, styles and modes:
// [name, level, style, cap, mode (standard if left out)]
const AI_GAMES = [
  ["easy reckless", "easy", "reckless", 60],
  ["medium casual", "medium", "casual", 60],
  ["medium aggressive", "medium", "aggressive", 60],
  ["advanced balanced", "advanced", "balanced", 40],
  ["advanced defensive", "advanced", "defensive", 40],
  // Added later: new games go last, as each game's seed is its place in this list
  ["random", "random", "balanced", 60],
  ["novice casual", "novice", "casual", 60],
  ["hard balanced", "hard", "balanced", 40],
  ["expert balanced", "expert", "balanced", 20],
  ["champion defensive", "champion", "defensive", 20],
  ["endless medium", "medium", "balanced", 40, "endless"],
  ["strike medium", "medium", "casual", 40, "strike"],
  ["elite medium", "medium", "aggressive", 40, "elite"],
  ["survival medium", "medium", "balanced", 40, "survival"],
];
const playAI = ([, level, style, cap, mode = "standard"], seed) => {
  const side = defaultSide(level, style);
  return playGame({ seed, red: side, black: side, cap, mode }).turns;
};

// Rules checked directly: [name, check returning true if it holds]
const afterNoBreaks = (mode) => ({ ...newGame(mode), turnsSinceEvent: DRAW_AFTER });
const RULE_CHECKS = [
  ["Standard is drawn after 100 moves without a break", () => gameResult(afterNoBreaks("standard")) === RESULT.draw],
  ["Endless isn't drawn after 100 moves without a break", () => gameResult(afterNoBreaks("endless")) === RESULT.playing],
  ["Survival isn't drawn after 100 moves without a break", () => gameResult(afterNoBreaks("survival")) === RESULT.playing],
  ["Endless keeps the repetition rule", () => gameResult({ ...newGame("endless"), repeats: 3 }) === RESULT.draw],
  // Red takes a Black Basalt (40) and a Granite (80) on its turn: 120, plus
  // 1 point for the turn
  [
    "Survival scores pieces taken and turns",
    () => {
      const start = newGame("survival");
      const board = start.board.map((row) => row.slice());
      board[1][1] = 0; // Basalt B8
      board[0][2] = 0; // Granite C9
      const { pieces, total } = survivalScore([start, { ...start, board, turn: start.turn === 1 ? 2 : 1 }]);
      return pieces === 2 && total === 121;
    },
  ],
  ["A move keeps the game's mode", () => applyMove(newGame("survival"), [7, 4, 6, 4]).mode === "survival"],
];

const actual = { replays: {}, ai: {} };
for (const path of replayFiles(join(root, "replays"))) {
  actual.replays[relative(root, path)] = playReplay(path);
}
AI_GAMES.forEach((game, i) => {
  actual.ai[game[0]] = playAI(game, i + 1);
});

if (update) {
  writeFileSync(snapshotFile, JSON.stringify(actual, null, 2) + "\n");
  console.log(
    `Saved ${Object.keys(actual.replays).length} replays and ${AI_GAMES.length} AI games to ${relative(root, snapshotFile)}`
  );
  process.exit(0);
}

let expected;
try {
  expected = JSON.parse(readFileSync(snapshotFile, "utf8"));
} catch {
  console.log(`No saved results in ${relative(root, snapshotFile)}: run pnpm test --update first`);
  process.exit(1);
}

let failed = 0;
const fail = (what, why) => {
  failed++;
  console.log(`FAIL ${what}: ${why}`);
};

// Replays
for (const [file, now] of Object.entries(actual.replays)) {
  const before = expected.replays[file];
  if (!before) {
    fail(file, "new file, not in the saved results (pnpm test --update to add it)");
    continue;
  }
  const changed = ["turns", "error", "result", "position"].filter((key) => before[key] !== now[key]);
  if (changed.length === 0) console.log(`ok   ${file}`);
  else {
    fail(
      file,
      changed.map((key) => `${key} was ${JSON.stringify(before[key])}, now ${JSON.stringify(now[key])}`).join("; ")
    );
  }
}
for (const file of Object.keys(expected.replays)) {
  if (!(file in actual.replays)) fail(file, "in the saved results but the file is gone");
}

// AI games
for (const [name, now] of Object.entries(actual.ai)) {
  const before = expected.ai[name];
  if (!before) {
    fail(`AI game ${name}`, "not in the saved results (pnpm test --update to add it)");
    continue;
  }
  const i = now.findIndex((turn, k) => turn !== before[k]);
  if (i === -1 && now.length === before.length) {
    console.log(`ok   AI game ${name} (${now.length} turns)`);
  } else if (i === -1) {
    fail(`AI game ${name}`, `${before.length} turns before, ${now.length} now`);
  } else {
    fail(`AI game ${name}`, `${rowName(i)} was ${before[i] ?? "(none)"}, now ${now[i]}`);
  }
}

// Rule checks
for (const [name, check] of RULE_CHECKS) {
  if (check()) console.log(`ok   rule: ${name}`);
  else fail(`rule: ${name}`, "doesn't hold");
}

const total = Object.keys(actual.replays).length + AI_GAMES.length + RULE_CHECKS.length;
console.log(failed ? `${failed} of ${total} checks failed` : `All ${total} checks pass`);
process.exit(failed ? 1 : 0);
