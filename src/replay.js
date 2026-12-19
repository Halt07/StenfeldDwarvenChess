// Turns a written-out game (move notation, see the Notation tab of
// guide.html) back into the moves the board plays: the dev replay tool, and
// the example boards in the Rules & Strategy Guide (src/miniBoard.js).
//
// The file can be laid out any way: one turn per line, the move list copied
// from the page ("1.  G C1-D1  B G7-H6"), or turns separated by commas. Every
// turn in the text is read in order and anything else (move numbers, "Draw",
// "Red wins") is ignored. Lines starting with // are comments.

import {
  BOARD_SIZE,
  pieceTypes,
  normalize,
  newGame,
  MODES,
  applyMove,
  legalMoves,
  gameResult,
  RESULT,
} from "./rules.js";
import { describeTurn } from "./moveNotation.js";

// A piece letter, a space, then squares joined by - x ~ ! ^ (each may end in
// # for the Marble), optionally followed by !! (a lost Basalt; the older
// " (lost)" is read as !!)
export const TURN = /(?<![\w!])(B!|[BSGM]) ([A-I][1-9]#?(?:[-x~!^][A-I][1-9]#?)+)(!!| \(lost\))?/g;

export const square = (name) => [BOARD_SIZE - Number(name[1]), "ABCDEFGHI".indexOf(name[0])];

// Where a turn sits in the move list, from its index in the game (0: Red's
// first): "row 4, Red". The move list numbers rows (a Red and a Black
// turn), so messages name turns the same way.
export const rowName = (index) =>
  `row ${Math.floor(index / 2) + 1}, ${index % 2 === 0 ? "Red" : "Black"}`;

const colorName = (color) => (color === pieceTypes.red ? "Red" : "Black");

// Why a move that isn't legal was refused, as far as the board shows it:
// the turn already ended, no piece on the square, or the other side's piece.
// Otherwise the piece just can't move that way.
function whyIllegal(state, [fromY, fromX, toY, toX], color, from, to) {
  if (state.turn !== color) {
    return `the turn is already over before the move from ${from}`; // extra movement attached to a turn
  }
  const movingPiece = state.board[fromY][fromX];
  if (movingPiece === pieceTypes.none) return `there's no piece on ${from}`; // no piece to move
  if (normalize(movingPiece) !== state.turn) {
    return `that's a ${colorName(normalize(movingPiece))} piece, but it's ${colorName(state.turn)}'s turn`;
  }
  if(state.board[toY][toX] !== pieceTypes.none) {
    return `there is a piece on ${to}`;
  }
  return "that move isn't legal here";
}

// Every turn written in the text, in order
export const readTurns = (text) =>
  [...text.replace(/^\s*\/\/.*$/gm, "").matchAll(TURN)].map((m) => m[0].replace(" (lost)", "!!"));

// Plays one written turn (e.g. "B C7xE9!F9xD7") from `state`, one move per
// step: each jump of a capture chain and each fall choice is its own move, as
// when it's played on the board. Checks every move is legal and that the turn
// it makes is written the same way. Returns { state, steps } (steps:
// { before, move, after }), or { error } saying why it can't be played.
export function playTurn(state, turn) {
  const path = turn.split(" ")[1].replace(/!!$/, ""); // a lost Basalt adds no step
  const squareNames = path.match(/[A-I][1-9]/g);
  const squares = squareNames.map(square);
  const separators = path.match(/[-x~!^]/g);
  const steps = [];
  const color = state.turn;

  for (const [k, separator] of separators.entries()) {
    const move = [...squares[k], ...squares[k + 1]];
    // A fall or crush is a move of its own only when the player chose the
    // side; otherwise it happened automatically with the landing move
    if ((separator === "!" || separator === "^") && !state.placeFrom) continue;
    if (!legalMoves(state).some((legal) => legal.join() === move.join())) {
      return { error: whyIllegal(state, move, color, squareNames[k], squareNames[k + 1]) };
    }
    const before = state;
    state = applyMove(state, move);
    steps.push({ before, move, after: state });
  }

  if (state.strikeFrom && state.turn === color) {
    // A Stenskred written without a capture: the Slate stayed put
    const [y, x] = state.strikeFrom;
    const before = state;
    state = applyMove(state, [y, x, y, x]);
    steps.push({ before, move: [y, x, y, x], after: state });
  }
  if (state.turn === color) return { error: "the turn isn't finished" }; // incomplete jump chain or fallen basalt position not chosen
  const played = describeTurn(steps);
  if (played !== turn) return { error: `incorrect notation, it should be written ${played}` }; // incorrect piece(e.g. B instead of S), movement type (e.g. -, ~, ^, or !), or missing event(# for shatter, or !! for lost basalt)
  return { state, steps };
}

// The game mode a written game names in a comment line such as
// "// Mode: Survival" (see MODES in rules.js), or null if it names none
export function replayMode(text) {
  const named = text.match(/^\s*\/\/\s*Mode:\s*(\w+)/im)?.[1].toLowerCase();
  return named && Object.hasOwn(MODES, named) ? named : null;
}

// The moves ([fromY, fromX, toY, toX]) that play the written turns from the
// start of a game in `mode` (see MODES in rules.js, and playTurn). If a turn
// can't be played, `error` says which, and `moves` stop before it.
export function replayMoves(text, mode = "standard") {
  const turns = readTurns(text);
  const moves = [];
  let state = newGame(mode);

  for (const [i, turn] of turns.entries()) {
    const fail = (why) => ({ moves, turns: i, error: `${rowName(i)} (${turn}): ${why}` });
    if (gameResult(state) !== RESULT.playing) return fail("the game is already over");
    const played = playTurn(state, turn);
    if (played.error) return fail(played.error);
    state = played.state;
    moves.push(...played.steps.map(({ move }) => move));
  }
  return { moves, turns: turns.length, error: null };
}
