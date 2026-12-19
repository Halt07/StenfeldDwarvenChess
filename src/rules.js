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
//     turnsSinceEvent,  // moves since a piece was last broken (capture or crush)
//     turnNumber,       // turns completed so far (a capture chain or fall
//                       // choice is part of the turn it belongs to)
//     chainFrom,        // [y, x] of a piece that must keep jumping, or null
//     placeFrom,        // [y, x] of a piece on an end row waiting to move
//                       // left or right (falling/returning), or null
//     placeChains,      // whether that piece got there by a capture, so it
//                       // keeps jumping after it lands if it can
//     strikeFrom,       // [y, x] of a Slate that just made a Stenskred and
//                       // may now capture from there, or null
//     shuffles,         // per colour: { move, count }: that side's last turn,
//                       // if it was a single plain step, and how many turns
//                       // in a row it has moved a piece back and forth
//                       // between the same two squares
//     history,          // positions so far, newest first: { key, prev }
//     repeats,          // times the current position has occurred
//   }
// A move is [fromY, fromX, toY, toX]. Placing a falling or returning piece is
// a move too: [y, x, y, x + 1] or [y, x, y, x - 1]. So is a Slate staying
// put after a Stenskred instead of capturing: [y, x, y, x].

export const BOARD_SIZE = 9;
export const DRAW_AFTER = 100; // moves without a piece being broken (capture or crush)
export const REPEATS_FOR_DRAW = 3; // the same position this many times is a draw
export const SHUFFLE_LIMIT = 10; // turns in a row one piece moves back and forth
// When the game would be drawn, a side with at least this many times the
// other's pieces wins instead
export const PIECE_RATIO = 2;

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

// Maps any piece to its colour (pieceTypes.red or pieceTypes.black); empty
// stays empty. A table lookup, as the AI asks this millions of times.
const COLOR_OF = [
  pieceTypes.none,
  pieceTypes.red, // red
  pieceTypes.black, // black
  pieceTypes.red, // redMarble
  pieceTypes.black, // blackMarble
  pieceTypes.red, // redSlate
  pieceTypes.black, // blackSlate
  pieceTypes.red, // redGranite
  pieceTypes.black, // blackGranite
  pieceTypes.red, // redReturn
  pieceTypes.black, // blackReturn
];
export const normalize = (piece) => COLOR_OF[piece] ?? piece;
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
//   STEP   - moves one square, or jumps an enemy piece
//   SLATE  - like step, but may also jump a friendly piece (Stenskred),
//            except in the middle of a capture chain
//   ATTACK - only jumps an enemy piece, never steps
// (numbers rather than names, as they're compared in every move search)
const STEP = 0;
const SLATE = 1;
const ATTACK = 2;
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
  [pieceTypes.red]: forward(STEP, UP),
  [pieceTypes.black]: forward(STEP, DOWN),
  [pieceTypes.redMarble]: [...diagonals(STEP), ...orthogonals(STEP)],
  [pieceTypes.blackMarble]: [...diagonals(STEP), ...orthogonals(STEP)],
  [pieceTypes.redSlate]: diagonals(SLATE),
  [pieceTypes.blackSlate]: diagonals(SLATE),
  [pieceTypes.redGranite]: [...diagonals(ATTACK), ...orthogonals(STEP)],
  [pieceTypes.blackGranite]: [...diagonals(ATTACK), ...orthogonals(STEP)],
  [pieceTypes.redReturn]: forward(STEP, DOWN),
  [pieceTypes.blackReturn]: forward(STEP, UP),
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
  const valid = [];
  forEachMove(board, y, x, (toY, toX) => valid.push([toY, toX]), jumpsOnly, inCaptureChain);
  return valid;
}

// Calls visit(toY, toX, jump) for each square validMoves would list, in the
// same order, without building the list: for the AI, which only counts
// moves and looks for jumps in every position it scores. `jump` is whether
// the move jumps a piece (the one halfway between).
export function forEachMove(board, y, x, visit, jumpsOnly = false, inCaptureChain = false) {
  const piece = board[y][x];
  const patterns = movePatterns[piece];
  if (!patterns) return;
  for (let p = 0; p < patterns.length; p++) {
    const [kind, nX, nY] = patterns[p];
    const overY = y + nY;
    const overX = x + nX;
    if (!inBounds(overY, overX)) continue;

    const over = board[overY][overX];
    if (over === pieceTypes.none) {
      if (kind !== ATTACK && !jumpsOnly) visit(overY, overX, false);
      continue;
    }

    const landY = y + 2 * nY;
    const landX = x + 2 * nX;
    if (!inBounds(landY, landX) || board[landY][landX] !== pieceTypes.none)
      continue;

    const friendly = comparePieces(over, piece);
    if (!friendly || (kind === SLATE && !inCaptureChain)) {
      visit(landY, landX, true);
    }
  }
}

// Every move the player to move can make. In a capture chain, only the
// chaining piece's jumps.
export function legalMoves(state) {
  const { board, turn, chainFrom, placeFrom, strikeFrom } = state;
  if (strikeFrom) {
    // After a Stenskred: capture from the landing square, or stay there
    const [y, x] = strikeFrom;
    return [
      ...validMoves(board, y, x, { jumpsOnly: true, inCaptureChain: true }).map(
        ([toY, toX]) => [y, x, toY, toX]
      ),
      [y, x, y, x],
    ];
  }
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

// A position: the board, whose turn it is, and any capture chain or fall
// choice in progress (the draw count isn't part of it). Positions are
// compared by a hash: a random number for each piece on each square, XORed
// together (Zobrist hashing). It's kept to 53 bits, as many as a number
// holds exactly, so two different positions practically never share a key.
const SQUARES = BOARD_SIZE * BOARD_SIZE;
const ZOBRIST = (() => {
  let seed = 0x2545f491;
  const next = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed >>> 0;
  };
  // Pieces 0-10 on each square, then the turn, chain and fall squares, and
  // whether a falling piece keeps jumping
  return Array.from({ length: (SQUARES + 2) * 11 * 2 + SQUARES * 4 }, next);
})();
const SIDE = SQUARES * 11 * 2;
const CHAIN = SIDE + 6; // turn keys use SIDE + 2 .. SIDE + 5
const PLACE = CHAIN + SQUARES * 2;
const PLACE_CHAINS = PLACE + SQUARES * 2;
function positionKey({ board, turn, chainFrom, placeFrom, placeChains, strikeFrom }) {
  let low = ZOBRIST[SIDE + turn * 2];
  let high = ZOBRIST[SIDE + turn * 2 + 1];
  for (let y = 0, i = 0; y < BOARD_SIZE; y++) {
    const row = board[y];
    for (let x = 0; x < BOARD_SIZE; x++, i++) {
      if (row[x]) {
        const k = (i * 11 + row[x]) * 2;
        low ^= ZOBRIST[k];
        high ^= ZOBRIST[k + 1];
      }
    }
  }
  if (strikeFrom) {
    const k = CHAIN + (strikeFrom[0] * BOARD_SIZE + strikeFrom[1]) * 2;
    low ^= ZOBRIST[k] ^ ZOBRIST[PLACE_CHAINS + 2];
    high ^= ZOBRIST[k + 1] ^ ZOBRIST[PLACE_CHAINS + 3];
  }
  if (chainFrom) {
    const k = CHAIN + (chainFrom[0] * BOARD_SIZE + chainFrom[1]) * 2;
    low ^= ZOBRIST[k];
    high ^= ZOBRIST[k + 1];
  }
  if (placeFrom) {
    const k = PLACE + (placeFrom[0] * BOARD_SIZE + placeFrom[1]) * 2;
    low ^= ZOBRIST[k];
    high ^= ZOBRIST[k + 1];
    if (placeChains) {
      low ^= ZOBRIST[PLACE_CHAINS];
      high ^= ZOBRIST[PLACE_CHAINS + 1];
    }
  }
  return (high >>> 11) * 0x100000000 + (low >>> 0); // 53 bits: exact in a number
}

// Adds `next` to the position history and counts how often it has occurred.
// Once a piece is broken or lost, earlier positions can never come back, so
// the history starts again.
function recordPosition(prev, next, pieceGone) {
  const key = positionKey(next);
  const history = pieceGone ? null : prev.history ?? null;
  let repeats = 1;
  for (let node = history; node; node = node.prev) {
    if (node.key === key) repeats++;
  }
  // The game's mode (see MODES) carries over from move to move
  const mode = next.mode ?? prev.mode ?? "standard";
  return { ...next, mode, history: { key, prev: history }, repeats };
}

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

// After a capture, the capturing piece at (y, x) keeps jumping if it can:
// its chain square, or null
const chainFromSquare = (board, y, x) =>
  validMoves(board, y, x, { jumpsOnly: true, inCaptureChain: true }).length > 0
    ? [y, x]
    : null;

// Updates `color`'s shuffle count for its turn: `move` is the whole turn if
// it was a single plain step or Stenskred, otherwise null (a capture, a
// fall, a chain)
const NO_SHUFFLE = { move: null, count: 0 };
function trackShuffle(state, color, move) {
  const shuffles = state.shuffles ?? {};
  const last = shuffles[color]?.move;
  const back =
    move &&
    last &&
    move[0] === last[2] &&
    move[1] === last[3] &&
    move[2] === last[0] &&
    move[3] === last[1];
  const record = move
    ? { move, count: back ? shuffles[color].count + 1 : 1 }
    : NO_SHUFFLE;
  return { ...shuffles, [color]: record };
}

// Returns the state after playing `move`. Does not change `state`.
export function applyMove(state, [fromY, fromX, toY, toX]) {
  // The Slate stays put after its Stenskred instead of capturing; the turn
  // ends (its shuffle count already includes the Stenskred)
  if (state.strikeFrom && fromY === toY && fromX === toX) {
    return recordPosition(
      state,
      {
        board: state.board,
        turn: opponent(state.turn),
        turnsSinceEvent: state.turnsSinceEvent,
        turnNumber: (state.turnNumber ?? 0) + 1,
        chainFrom: null,
        placeFrom: null,
        placeChains: false,
        strikeFrom: null,
        shuffles: state.shuffles,
      },
      false
    );
  }
  const board = copyBoard(state.board);
  const piece = board[fromY][fromX];
  let turnsSinceEvent = state.turnsSinceEvent + 1;
  board[fromY][fromX] = pieceTypes.none;

  // Moving a piece that fell or returned onto the chosen side square (or
  // crushing the enemy piece there). If it fell on a capture, it keeps
  // jumping from where it lands if it can; otherwise the turn ends.
  // This choice is part of the same turn, so it isn't counted as another
  // move towards the draw; a crush breaks a piece, so it resets the count.
  if (state.placeFrom) {
    const crush = board[toY][toX] !== pieceTypes.none;
    landBeside(board, toY, toX, piece);
    const chainFrom =
      state.placeChains && !crush ? chainFromSquare(board, toY, toX) : null;
    return recordPosition(
      state,
      {
        board,
        turn: chainFrom ? state.turn : opponent(state.turn),
        turnsSinceEvent: crush ? 0 : state.turnsSinceEvent,
        turnNumber: (state.turnNumber ?? 0) + (chainFrom ? 0 : 1),
        chainFrom,
        placeFrom: null,
        placeChains: false,
        strikeFrom: null,
        shuffles: trackShuffle(state, state.turn, null),
      },
      crush
    );
  }

  // A piece reaching an end row falls or returns, moving one square left or
  // right (see fallTargets). With two options the player chooses (placeFrom:
  // the piece waits on its landing square); with one it goes there; with
  // none the piece is lost. Only a crush resets the draw count; a plain fall
  // or return doesn't.
  let placeFrom = null;
  let landedAt = null; // where the piece ends up, unless crushed, lost or waiting
  let pieceGone = false; // a piece broken or lost: no earlier position can recur
  if (fallsOrReturns(piece, toY)) {
    const sides = fallTargets(board, toY, toX, piece);
    if (sides.length === 2) {
      board[toY][toX] = piece;
      placeFrom = [toY, toX];
    } else if (sides.length === 1) {
      const crush = board[toY][sides[0]] !== pieceTypes.none;
      if (crush) turnsSinceEvent = 0;
      landBeside(board, toY, sides[0], piece);
      pieceGone = crush;
      if (!crush) landedAt = [toY, sides[0]];
    } else {
      pieceGone = true; // lost
    }
  } else {
    board[toY][toX] = piece;
    landedAt = [toY, toX];
  }

  // Jumps: an enemy piece is broken; a friendly piece (Slate) is left alone.
  // Shattering the Marble ends the turn; so does a friendly jump (Stenskred)
  // unless the Slate can capture from where it lands (strikeFrom). Only
  // breaking a piece resets the draw count.
  const isJump = Math.abs(toY - fromY) > 1 || Math.abs(toX - fromX) > 1;
  let chainBlocked = false;
  let stenskred = false;
  if (isJump) {
    const overY = (toY + fromY) / 2;
    const overX = (toX + fromX) / 2;
    const over = board[overY][overX];
    if (comparePieces(over, piece)) {
      chainBlocked = true;
      stenskred = true;
    } else {
      if (over === marbleOf(opponent(normalize(piece)))) chainBlocked = true;
      board[overY][overX] = pieceTypes.none;
      pieceGone = true;
      turnsSinceEvent = 0;
    }
  }

  // After a capture the same piece must keep jumping while it can. A piece
  // that falls or returns on this jump keeps jumping (as its new type) from
  // the square it falls to: straight away if that was its only side, or
  // after the player chooses the side (placeChains).
  const capture = isJump && !chainBlocked;
  const chainFrom =
    capture && landedAt ? chainFromSquare(board, ...landedAt) : null;
  // A Slate whose Stenskred lands where it can jump an enemy piece may
  // capture straight away (then the chain continues as usual), or stay
  const strikeFrom = stenskred ? chainFromSquare(board, toY, toX) : null;

  return recordPosition(
    state,
    {
      board,
      turn: chainFrom || placeFrom || strikeFrom ? state.turn : opponent(state.turn),
      turnsSinceEvent,
      turnNumber: (state.turnNumber ?? 0) + (chainFrom || placeFrom || strikeFrom ? 0 : 1),
      chainFrom,
      placeFrom,
      placeChains: placeFrom !== null && capture,
      strikeFrom,
      // A plain step or a Stenskred is a whole turn; anything else resets
      // the count
      shuffles: trackShuffle(
        state,
        state.turn,
        !state.chainFrom && (!isJump || stenskred) && !fallsOrReturns(piece, toY)
          ? [fromY, fromX, toY, toX]
          : null
      ),
    },
    pieceGone
  );
}

/* GAME MODES */

// Starting layouts, as Red's pieces (B Basalt, S Slate, G Granite, M Marble)
// on Red's side of the board; Black's are the same, mirrored onto rows 7-9
export const LAYOUTS = {
  // 7 Basalts, 2 Slates, 4 Granites and the Marble
  standard: "S A1, G C1, M E1, G G1, S I1, B B2, B D2, B F2, B H2, G A3, B C3, B E3, B G3, G I3",
  // No Basalts: Slates beside the Marble, Granites across row 2, Slates on
  // the edges of row 3
  strike: "S D1, M E1, S F1, G B2, G C2, G G2, G H2, S A3, S I3",
  // The Marble and two Granites
  survival: "G D2, M E2, G F2",
};

// Game modes, each played at its own address (/StenfeldDwarvenChess/<path>;
// Standard at the top). Each side's starting layout, and whether the game is
// called after DRAW_AFTER moves without a break (repetition and shuffling
// always apply).
export const MODES = {
  standard: { name: "Standard", red: "standard", black: "standard", noBreaksDraw: true },
  endless: { name: "Endless", red: "standard", black: "standard", noBreaksDraw: false },
  strike: { name: "Strike", red: "strike", black: "standard", noBreaksDraw: true },
  elite: { name: "Elite", red: "strike", black: "strike", noBreaksDraw: true },
  // How long Red survives and how many pieces it takes with it (to be scored
  // on that; not yet), so like Endless it isn't drawn for want of breaks
  survival: { name: "Survival", red: "survival", black: "standard", noBreaksDraw: false },
};

const PIECE_CODES = {
  [pieceTypes.red]: { B: pieceTypes.red, S: pieceTypes.redSlate, G: pieceTypes.redGranite, M: pieceTypes.redMarble },
  [pieceTypes.black]: { B: pieceTypes.black, S: pieceTypes.blackSlate, G: pieceTypes.blackGranite, M: pieceTypes.blackMarble },
};

// The starting board for a mode: Red's layout on rows 1-3, Black's mirrored
// onto rows 9-7
export function startingBoard(mode = "standard") {
  const board = Array.from({ length: BOARD_SIZE }, () => new Array(BOARD_SIZE).fill(pieceTypes.none));
  for (const color of [pieceTypes.red, pieceTypes.black]) {
    const layout = LAYOUTS[MODES[mode][color === pieceTypes.red ? "red" : "black"]];
    for (const placed of layout.split(",")) {
      const [kind, square] = placed.trim().split(" ");
      const x = "ABCDEFGHI".indexOf(square[0]);
      const row = Number(square[1]); // 1-9, Red's side first
      const y = color === pieceTypes.red ? BOARD_SIZE - row : row - 1;
      board[y][x] = PIECE_CODES[color][kind];
    }
  }
  return board;
}

/* GAME STATE */

export const newGame = (mode = "standard") =>
  recordPosition({}, {
  mode,
  board: startingBoard(mode),
  turn: pieceTypes.red,
  turnsSinceEvent: 0,
  turnNumber: 0,
  chainFrom: null,
  placeFrom: null,
  placeChains: false,
  strikeFrom: null,
  shuffles: { [pieceTypes.red]: NO_SHUFFLE, [pieceTypes.black]: NO_SHUFFLE },
}, true);

const hasMarble = (board, color) =>
  board.some((row) => row.includes(marbleOf(color)));

// Whether the player to move has any legal move. Stops at the first piece
// that can move instead of listing every move.
function hasAnyMove(state) {
  const { board, turn, chainFrom, placeFrom, strikeFrom } = state;
  if (chainFrom || placeFrom || strikeFrom) return legalMoves(state).length > 0;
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
// The game is also called after DRAW_AFTER moves without a piece being
// broken, when the same position occurs REPEATS_FOR_DRAW times, or when a
// side moves a piece back and forth SHUFFLE_LIMIT turns in a row; see
// calledWinner for who, if anyone, wins then.
export function gameResult(state) {
  const { board, turn } = state;
  if (!hasMarble(board, turn) || !hasAnyMove(state)) {
    return opponent(turn);
  }
  if (drawReason(state)) return calledWinner(state) ?? RESULT.draw;
  return RESULT.playing;
}

// The winner of a called game, or null for a draw. A side with PIECE_RATIO
// times the other's pieces wins. Shuffling can't help the side doing it: if
// it has fewer pieces, it loses.
function calledWinner(state) {
  const { board } = state;
  if (drawReason(state) === "shuffling") {
    const shuffler = shufflerOf(state);
    const counts = pieceCounts(board);
    if (counts[shuffler] < counts[opponent(shuffler)]) return opponent(shuffler);
  }
  return winnerOnPieces(board);
}

// The side that reached SHUFFLE_LIMIT, or null
export function shufflerOf(state) {
  for (const [color, { count }] of Object.entries(state.shuffles ?? {})) {
    if (count >= SHUFFLE_LIMIT) return Number(color);
  }
  return null;
}

// Each side's number of pieces: { [pieceTypes.red]: n, [pieceTypes.black]: n }
export function pieceCounts(board) {
  const counts = { [pieceTypes.red]: 0, [pieceTypes.black]: 0 };
  for (const row of board) {
    for (const piece of row) if (piece) counts[normalize(piece)]++;
  }
  return counts;
}

// The side with at least PIECE_RATIO times the other's pieces, or null
export function winnerOnPieces(board) {
  const { [pieceTypes.red]: red, [pieceTypes.black]: black } = pieceCounts(board);
  if (red >= black * PIECE_RATIO) return RESULT.redWins;
  if (black >= red * PIECE_RATIO) return RESULT.blackWins;
  return null;
}

// Why the game was called (a draw, or a win on pieces): "repetition",
// "no breaks" (DRAW_AFTER moves without a piece broken), "shuffling", or
// null if none applies. Only meaningful once gameResult says the game is
// over; a game won by shattering the Marble or leaving the opponent no moves
// can still have one, so check that first (see endedOnPieces).
// Shuffling is checked first: its rule is stricter, so a shuffle that also
// repeats the position or reaches DRAW_AFTER is judged as shuffling.
// Endless and Survival have no "no breaks" rule.
export function drawReason(state) {
  if (shufflerOf(state) !== null) return "shuffling";
  if (state.repeats >= REPEATS_FOR_DRAW) return "repetition";
  const { noBreaksDraw } = MODES[state.mode ?? "standard"];
  if (noBreaksDraw && state.turnsSinceEvent >= DRAW_AFTER) return "no breaks";
  return null;
}

// Whether a finished game was won on pieces (rather than by shattering the
// Marble or leaving the opponent without a move)
export function endedOnPieces(state) {
  const { board, turn } = state;
  return (
    hasMarble(board, turn) &&
    hasAnyMove(state) &&
    drawReason(state) !== null &&
    calledWinner(state) !== null
  );
}

// Debug helper
export const printBoard = (board) => {
  console.log("Board:");
  for (const row of board) {
    console.log(row.map((p) => (p === 0 ? "." : String(p)).padStart(2)).join(" "));
  }
};
