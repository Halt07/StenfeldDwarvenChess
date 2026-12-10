// Game rules for Stenfeld - Dwarven Chess.
//
// Everything here is pure: no globals, no drawing. Functions take the game
// state (or a board) and return new values, so the UI and the AI share one
// copy of the rules and the AI can search without disturbing the real game.
//
// A game state is:
//   {
//     board,            // 9x9 array of pieceTypes, board[y][x]
//     turn,             // pieceTypes.red or pieceTypes.black: who moves next
//     turnsSinceEvent,  // moves since the last capture, fall or return
//     chainFrom,        // [y, x] of a piece that must keep jumping, or null
//     placeFrom,        // [y, x] of a piece on an end row waiting to move
//                       // left or right (falling/returning), or null
//   }
// A move is [fromY, fromX, toY, toX]. Placing a falling or returning piece is
// a move too: [y, x, y, x + 1] or [y, x, y, x - 1].

export const BOARD_SIZE = 9;
export const DRAW_AFTER = 100; // moves without a capture, fall or return

export const pieceTypes = {
  none: 0,
  red: 1,
  black: 2,
  redMarble: 3,
  blackMarble: 4,
  redSlate: 5,
  blackSlate: 6,
  redGranite: 7,
  blackGranite: 8,
  redReturn: 9,
  blackReturn: 10,
};

// gameResult() values
export const RESULT = {
  playing: 0,
  redWins: pieceTypes.red,
  blackWins: pieceTypes.black,
  draw: 3,
};

// Maps any piece to its colour (pieceTypes.red or pieceTypes.black)
export const normalize = (piece) => {
  switch (piece) {
    case pieceTypes.redMarble:
    case pieceTypes.redSlate:
    case pieceTypes.redGranite:
    case pieceTypes.redReturn:
      return pieceTypes.red;
    case pieceTypes.blackMarble:
    case pieceTypes.blackSlate:
    case pieceTypes.blackGranite:
    case pieceTypes.blackReturn:
      return pieceTypes.black;
  }
  return piece;
};
export const comparePieces = (a, b) => normalize(a) === normalize(b);
export const opponent = (color) =>
  color === pieceTypes.red ? pieceTypes.black : pieceTypes.red;

export const marbleOf = (color) =>
  color === pieceTypes.red ? pieceTypes.redMarble : pieceTypes.blackMarble;

const inBounds = (y, x) =>
  y >= 0 && y < BOARD_SIZE && x >= 0 && x < BOARD_SIZE;

export const copyBoard = (board) => board.map((row) => row.slice());

/* MOVEMENT */

// How each piece moves, as [kind, nX, nY] directions:
//   step   - moves one square, or jumps an enemy piece
//   slate  - like step, but may also jump a friendly piece (Stenskred),
//            except in the middle of a capture chain
//   attack - only jumps an enemy piece, never steps
const UP = -1;
const DOWN = 1;
const forward = (kind, nY) => [
  [kind, 1, nY],
  [kind, -1, nY],
];
const diagonals = (kind) => [...forward(kind, DOWN), ...forward(kind, UP)];
const orthogonals = (kind) => [
  [kind, 1, 0],
  [kind, -1, 0],
  [kind, 0, 1],
  [kind, 0, -1],
];

const movePatterns = {
  [pieceTypes.red]: forward("step", UP),
  [pieceTypes.black]: forward("step", DOWN),
  [pieceTypes.redMarble]: [...diagonals("step"), ...orthogonals("step")],
  [pieceTypes.blackMarble]: [...diagonals("step"), ...orthogonals("step")],
  [pieceTypes.redSlate]: diagonals("slate"),
  [pieceTypes.blackSlate]: diagonals("slate"),
  [pieceTypes.redGranite]: [...diagonals("attack"), ...orthogonals("step")],
  [pieceTypes.blackGranite]: [...diagonals("attack"), ...orthogonals("step")],
  [pieceTypes.redReturn]: forward("step", DOWN),
  [pieceTypes.blackReturn]: forward("step", UP),
};

// Squares [toY, toX] the piece at (y, x) can move to.
// jumpsOnly: only jumps (used to continue a capture chain).
// inCaptureChain: the piece has already captured this turn, so a Slate may
// not jump a friendly piece.
export function validMoves(
  board,
  y,
  x,
  { jumpsOnly = false, inCaptureChain = false } = {}
) {
  const piece = board[y][x];
  const valid = [];
  for (const [kind, nX, nY] of movePatterns[piece] || []) {
    const overY = y + nY;
    const overX = x + nX;
    if (!inBounds(overY, overX)) continue;

    const over = board[overY][overX];
    if (over === pieceTypes.none) {
      if (kind !== "attack" && !jumpsOnly) valid.push([overY, overX]);
      continue;
    }

    const landY = y + 2 * nY;
    const landX = x + 2 * nX;
    if (!inBounds(landY, landX) || board[landY][landX] !== pieceTypes.none)
      continue;

    const friendly = comparePieces(over, piece);
    if (!friendly || (kind === "slate" && !inCaptureChain)) {
      valid.push([landY, landX]);
    }
  }
  return valid;
}

// Every move the player to move can make. In a capture chain, only the
// chaining piece's jumps.
export function legalMoves(state) {
  const { board, turn, chainFrom, placeFrom } = state;
  if (placeFrom) {
    const [y, x] = placeFrom;
    return fallTargets(board, y, x, board[y][x]).map((toX) => [y, x, y, toX]);
  }
  if (chainFrom) {
    const [y, x] = chainFrom;
    return validMoves(board, y, x, {
      jumpsOnly: true,
      inCaptureChain: true,
    }).map(([toY, toX]) => [y, x, toY, toX]);
  }

  const moves = [];
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (normalize(board[y][x]) !== turn) continue;
      for (const [toY, toX] of validMoves(board, y, x)) {
        moves.push([y, x, toY, toX]);
      }
    }
  }
  return moves;
}

// Squares [toY, toX] the piece at (y, x) may legally move to right now
export const targetsFrom = (state, y, x) =>
  legalMoves(state)
    .filter(([fromY, fromX]) => fromY === y && fromX === x)
    .map(([, , toY, toX]) => [toY, toX]);

/* PLAYING A MOVE */

// Basalt reaching either end row falls (+8); a Fallen Basalt reaching either
// end row returns (-8)
const fallsOrReturns = (piece, toY) =>
  (toY === 0 || toY === BOARD_SIZE - 1) &&
  (piece === pieceTypes.red ||
    piece === pieceTypes.black ||
    piece === pieceTypes.redReturn ||
    piece === pieceTypes.blackReturn);
const fallenOrReturned = (piece) =>
  piece === pieceTypes.red || piece === pieceTypes.black ? piece + 8 : piece - 8;

// Columns beside (y, x) a falling or returning `piece` can move to, right
// first, then left: the free side squares, or if neither is free, the sides
// holding an enemy piece (which it crushes). Empty if both are blocked by
// friendly pieces or the board edge.
const fallTargets = (board, y, x, piece) => {
  const sides = [x + 1, x - 1].filter((side) => inBounds(y, side));
  const free = sides.filter((side) => board[y][side] === pieceTypes.none);
  if (free.length > 0) return free;
  return sides.filter((side) => !comparePieces(board[y][side], piece));
};

// Moves a falling or returning `piece` onto column `side` of row y. On an
// empty square it lands as its new type; on an enemy piece it crushes it and
// both are destroyed (crushing the Marble shatters it).
const landBeside = (board, y, side, piece) => {
  board[y][side] =
    board[y][side] === pieceTypes.none
      ? fallenOrReturned(piece)
      : pieceTypes.none;
};

// Returns the state after playing `move`. Does not change `state`.
export function applyMove(state, [fromY, fromX, toY, toX]) {
  const board = copyBoard(state.board);
  const piece = board[fromY][fromX];
  let turnsSinceEvent = state.turnsSinceEvent + 1;
  board[fromY][fromX] = pieceTypes.none;

  // Moving a piece that fell or returned onto the chosen side square (or
  // crushing the enemy piece there); the turn ends
  if (state.placeFrom) {
    landBeside(board, toY, toX, piece);
    return {
      board,
      turn: opponent(state.turn),
      turnsSinceEvent: 0,
      chainFrom: null,
      placeFrom: null,
    };
  }

  // A piece reaching an end row falls or returns, moving one square left or
  // right (see fallTargets). With two options the player chooses (placeFrom:
  // the piece waits on its landing square); with one it goes there; with
  // none the piece is lost.
  let placeFrom = null;
  if (fallsOrReturns(piece, toY)) {
    const sides = fallTargets(board, toY, toX, piece);
    if (sides.length === 2) {
      board[toY][toX] = piece;
      placeFrom = [toY, toX];
    } else if (sides.length === 1) {
      landBeside(board, toY, sides[0], piece);
    }
    turnsSinceEvent = 0;
  } else {
    board[toY][toX] = piece;
  }

  // Jumps: an enemy piece is broken; a friendly piece (Slate) is left alone.
  // A friendly jump or shattering the Marble ends the turn.
  const isJump = Math.abs(toY - fromY) > 1 || Math.abs(toX - fromX) > 1;
  let chainBlocked = false;
  if (isJump) {
    const overY = (toY + fromY) / 2;
    const overX = (toX + fromX) / 2;
    const over = board[overY][overX];
    if (comparePieces(over, piece)) {
      chainBlocked = true; // friendly jump
    } else {
      if (over === marbleOf(opponent(normalize(piece)))) chainBlocked = true;
      board[overY][overX] = pieceTypes.none;
    }
    turnsSinceEvent = 0;
  }

  // After a capture the same piece must keep jumping while it can. A piece
  // that falls or returns on this jump stops jumping.
  let chainFrom = null;
  if (
    isJump &&
    !chainBlocked &&
    !fallsOrReturns(piece, toY) &&
    board[toY][toX] === piece
  ) {
    const next = validMoves(board, toY, toX, {
      jumpsOnly: true,
      inCaptureChain: true,
    });
    if (next.length > 0) chainFrom = [toY, toX];
  }

  return {
    board,
    turn: chainFrom || placeFrom ? state.turn : opponent(state.turn),
    turnsSinceEvent,
    chainFrom,
    placeFrom,
  };
}

/* GAME STATE */

export const newGame = () => ({
  board: [
    [6, 0, 8, 0, 4, 0, 8, 0, 6],
    [0, 2, 0, 2, 0, 2, 0, 2, 0],
    [8, 0, 2, 0, 2, 0, 2, 0, 8],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [7, 0, 1, 0, 1, 0, 1, 0, 7],
    [0, 1, 0, 1, 0, 1, 0, 1, 0],
    [5, 0, 7, 0, 3, 0, 7, 0, 5],
  ],
  turn: pieceTypes.red,
  turnsSinceEvent: 0,
  chainFrom: null,
  placeFrom: null,
});

const hasMarble = (board, color) =>
  board.some((row) => row.includes(marbleOf(color)));

// Whether the player to move has any legal move. Stops at the first piece
// that can move instead of listing every move.
function hasAnyMove(state) {
  const { board, turn, chainFrom, placeFrom } = state;
  if (chainFrom || placeFrom) return legalMoves(state).length > 0;
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (normalize(board[y][x]) === turn && validMoves(board, y, x).length) {
        return true;
      }
    }
  }
  return false;
}

// RESULT.playing, RESULT.redWins, RESULT.blackWins or RESULT.draw.
// The player to move loses if their Marble is shattered or they cannot move.
export function gameResult(state) {
  const { board, turn, turnsSinceEvent } = state;
  if (!hasMarble(board, turn) || !hasAnyMove(state)) {
    return opponent(turn);
  }
  if (turnsSinceEvent >= DRAW_AFTER) return RESULT.draw;
  return RESULT.playing;
}

// Debug helper
export const printBoard = (board) => {
  console.log("Board:");
  for (const row of board) {
    console.log(row.map((p) => (p === 0 ? "." : String(p)).padStart(2)).join(" "));
  }
};
