// Survival mode's score (see MODES in rules.js): Red starts with only its
// Marble and two Granites against a full Black side, and scores for how many
// of Black's pieces it takes with it and how long it lasts.
//   Pieces: the AI's default value of each piece broken (see
//   DEFAULT_PREFERENCES in ai.js), times PIECE_MULTIPLIER: Basalt 40, Fallen
//   Basalt 50, Slate 60, Granite 80, and Black's Marble 1000.
//   Turns: POINTS_PER_TURN for every turn played (Red's and Black's).

import { pieceTypes, normalize } from "./rules.js";
import { DEFAULT_PREFERENCES, pieceKind } from "./ai.js";

export const PIECE_MULTIPLIER = 10;
export const POINTS_PER_TURN = 1;

// Points for breaking each kind of piece ("basalt", "fallen", "slate", ...)
export const PIECE_POINTS = Object.fromEntries(
  Object.entries(DEFAULT_PREFERENCES.value).map(([kind, value]) => [kind, value * PIECE_MULTIPLIER])
);

// How many of each of Black's pieces (by piece code) are on the board
const blackPieces = (board) => {
  const counts = {};
  for (const row of board) {
    for (const piece of row) {
      if (piece && normalize(piece) === pieceTypes.black) counts[piece] = (counts[piece] ?? 0) + 1;
    }
  }
  return counts;
};

// The score so far, from the game's positions: positions[0] is the start and
// each later one the position after a finished turn. Black's pieces only
// change during Red's turns by being broken (falling and returning happen on
// Black's own turns), so whatever is missing after a Red turn was taken.
// Returns { pieces, piecePoints, turns, turnPoints, total }.
export function survivalScore(positions) {
  let pieces = 0;
  let piecePoints = 0;
  for (let i = 1; i < positions.length; i++) {
    const before = positions[i - 1];
    if (before.turn !== pieceTypes.red) continue;
    const had = blackPieces(before.board);
    const has = blackPieces(positions[i].board);
    for (const [piece, count] of Object.entries(had)) {
      const broken = Math.max(0, count - (has[piece] ?? 0));
      pieces += broken;
      piecePoints += broken * PIECE_POINTS[pieceKind(Number(piece))];
    }
  }
  const turns = positions.length - 1;
  const turnPoints = turns * POINTS_PER_TURN;
  return { pieces, piecePoints, turns, turnPoints, total: piecePoints + turnPoints };
}
