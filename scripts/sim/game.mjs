// Plays one AI vs AI game, as the page does in AI vs AI mode, for the
// simulation harness (scripts/simulate.mjs) and the tests (scripts/test.mjs).
// Everything comes from a seed, so the same seed and settings always play
// the same game.

import {
  computerMove,
  DIFFICULTIES,
  STYLES,
  PIECE_KINDS,
  DEFAULT_PREFERENCES,
} from "../../src/ai.js";
import {
  pieceTypes,
  RESULT,
  newGame,
  applyMove,
  gameResult,
  drawReason,
  endedOnPieces,
  marbleOf,
  normalize,
} from "../../src/rules.js";
import { survivalScore } from "../../src/score.js";
import { describeTurn } from "../../src/moveNotation.js";

// A seeded random number generator (mulberry32): numbers in [0, 1), the same
// sequence for the same seed
export function seededRandom(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One side's AI settings: { level, style, value, likes }, from defaults
export const defaultSide = (level, style) => ({
  level,
  style,
  value: { ...DEFAULT_PREFERENCES.value },
  likes: { ...DEFAULT_PREFERENCES.likes },
});

// Applies a written setting like "level=advanced,style=defensive,like.slate=1,
// value.fallen=5" to `side` (a copy is returned). Throws on anything unknown.
export function applySpec(side, spec = "") {
  const result = structuredClone(side);
  for (const part of spec.split(",").map((p) => p.trim()).filter(Boolean)) {
    const [key, value] = part.split("=").map((s) => s?.trim());
    if (value === undefined || value === "") throw new Error(`"${part}" needs a value (key=value)`);
    if (key === "level") {
      if (!Object.hasOwn(DIFFICULTIES, value)) {
        throw new Error(`unknown level "${value}" (${Object.keys(DIFFICULTIES).join(", ")})`);
      }
      result.level = value;
    } else if (key === "style") {
      if (!Object.hasOwn(STYLES, value)) {
        throw new Error(`unknown style "${value}" (${Object.keys(STYLES).join(", ")})`);
      }
      result.style = value;
    } else if (key === "depth") {
      // Overrides the side's level's search depth (see DIFFICULTIES)
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 6) throw new Error(`"${part}": depth must be a whole number from 1 to 6`);
      result.depth = n;
    } else if (key === "margin" || key === "blunder") {
      // Overrides one setting of the side's level (see DIFFICULTIES)
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0 || (key === "blunder" && n > 1)) {
        throw new Error(`"${part}": ${value} isn't a ${key === "blunder" ? "chance from 0 to 1" : "number 0 or more"}`);
      }
      result[key] = n;
    } else if (/^(like|likes|value)\./.test(key)) {
      const [field, kind] = key.split(".");
      if (!Object.hasOwn(PIECE_KINDS, kind)) {
        throw new Error(`unknown piece "${kind}" (${Object.keys(PIECE_KINDS).join(", ")})`);
      }
      const n = Number(value);
      if (!Number.isFinite(n)) throw new Error(`"${part}": ${value} isn't a number`);
      result[field === "value" ? "value" : "likes"][kind] = n;
    } else {
      throw new Error(`unknown setting "${key}" (level, style, depth, margin, blunder, like.<piece>, value.<piece>)`);
    }
  }
  return result;
}

// Pieces of each kind a side has: B (Basalts, fallen or not), S, G, M
const KIND_LETTER = {
  [pieceTypes.red]: "B",
  [pieceTypes.black]: "B",
  [pieceTypes.redReturn]: "B",
  [pieceTypes.blackReturn]: "B",
  [pieceTypes.redSlate]: "S",
  [pieceTypes.blackSlate]: "S",
  [pieceTypes.redGranite]: "G",
  [pieceTypes.blackGranite]: "G",
  [pieceTypes.redMarble]: "M",
  [pieceTypes.blackMarble]: "M",
};
export function piecesLeft(board) {
  const left = { red: { B: 0, S: 0, G: 0, M: 0 }, black: { B: 0, S: 0, G: 0, M: 0 } };
  for (const row of board) {
    for (const piece of row) {
      if (!piece) continue;
      left[normalize(piece) === pieceTypes.red ? "red" : "black"][KIND_LETTER[piece]]++;
    }
  }
  return left;
}
// Each side's pieces at the start of a game in `mode` (see MODES)
export const startingPieces = (mode = "standard") => piecesLeft(newGame(mode).board);

const COLOR_NAME = { [pieceTypes.red]: "red", [pieceTypes.black]: "black" };

// Plays a game between `red` and `black` (side settings, see defaultSide)
// until it ends or `cap` turns have been played. Returns the record the
// harness saves:
//   result:  "red", "black", "draw" or "unfinished"
//   how:     "shattered", "no moves", "on pieces", "draw" or "unfinished"
//   reason:  why a game was called ("no breaks", "repetition", "shuffling"),
//            else null
//   turns:   every turn in move notation, Red's first
//   left:    pieces of each kind each side has at the end
export function playGame({ seed, red, black, cap = 800, mode = "standard" }) {
  const random = seededRandom(seed);
  const sides = { [pieceTypes.red]: red, [pieceTypes.black]: black };
  let state = newGame(mode);
  const turns = [];
  const positions = [state]; // after each turn, for Survival's score
  let steps = [];

  while (gameResult(state) === RESULT.playing && state.turnNumber < cap) {
    const { level, style, value, likes, depth, margin, blunder } = sides[state.turn];
    // The level's settings, with any depth/margin/blunder override
    const settings = { ...DIFFICULTIES[level] };
    if (depth !== undefined) settings.depth = depth;
    if (margin !== undefined) settings.margin = margin;
    if (blunder !== undefined) settings.blunderChance = blunder;
    const move = computerMove(state, state.turn, settings, style, random, { value, likes });
    const before = state;
    state = applyMove(state, move);
    steps.push({ before, move, after: state });
    if (state.turn !== before.turn) {
      turns.push(describeTurn(steps));
      positions.push(state);
      steps = [];
    }
  }

  const result = gameResult(state);
  let how;
  if (result === RESULT.playing) how = "unfinished";
  else if (result === RESULT.draw) how = "draw";
  else if (endedOnPieces(state)) how = "on pieces";
  else {
    const loser = result === RESULT.redWins ? pieceTypes.black : pieceTypes.red;
    const marbleLeft = state.board.some((row) => row.includes(marbleOf(loser)));
    how = marbleLeft ? "no moves" : "shattered";
  }
  return {
    seed,
    mode,
    red,
    black,
    cap,
    result: result === RESULT.playing ? "unfinished" : result === RESULT.draw ? "draw" : COLOR_NAME[result],
    how,
    reason: how === "draw" || how === "on pieces" ? drawReason(state) : null,
    length: turns.length,
    left: piecesLeft(state.board),
    // Survival only: Red's score (see src/score.js)
    ...(mode === "survival" ? { score: survivalScore(positions) } : {}),
    turns,
  };
}
