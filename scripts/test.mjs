// Checks that the rules and the AI still play as they did, against results
// saved in scripts/test-snapshot.json:
//   - every replay file in replays/ is played through the rules: how far it
//     gets (and why it stops), the result, and the final position
//   - a few short seeded AI vs AI games: every turn
// A change that alters play fails here and names the first difference. If
// the change was intended (a rule or AI change), save the new results with
//   pnpm test --update
// Run with: pnpm test (which also runs pnpm check-guide)

import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { replayMoves, rowName } from "../src/replay.js";
import { newGame, applyMove, gameResult, RESULT } from "../src/rules.js";
import { playGame, defaultSide } from "./sim/game.mjs";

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

// How a replay file plays: turns played, why it stopped, and where it ended
function playReplay(path) {
  const { moves, turns, error } = replayMoves(readFileSync(path, "utf8"));
  let state = newGame();
  for (const move of moves) state = applyMove(state, move);
  return {
    turns,
    error,
    result: RESULT_NAME[gameResult(state)],
    // One character a square (piece 10 written as "a"), a row at a time
    position: state.board.map((row) => row.map((p) => p.toString(11)).join("")).join("/"),
  };
}

// Short AI games across the levels and styles: [name, level, style, cap]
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
];
const playAI = ([, level, style, cap], seed) => {
  const side = defaultSide(level, style);
  return playGame({ seed, red: side, black: side, cap }).turns;
};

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

const total = Object.keys(actual.replays).length + AI_GAMES.length;
console.log(failed ? `${failed} of ${total} checks failed` : `All ${total} checks pass`);
process.exit(failed ? 1 : 0);
