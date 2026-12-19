import {
  BOARD_SIZE,
  RESULT,
  pieceTypes,
  normalize,
  opponent,
  marbleOf,
  validMoves,
  forEachMove,
  legalMoves,
  applyMove,
  gameResult,
  newGame,
  DRAW_AFTER,
} from "./rules.js";

// Difficulty levels.
//   depth:         how many turns ahead the AI searches
//   margin:        picks at random among moves scoring within this much of
//                  the best (a Basalt is worth 4), so it isn't predictable
//   blunderChance: chance of ignoring the search and playing a random move
//                  (Random's 1 never searches, so its depth and margin are unused)
export const DIFFICULTIES = {
  random: { label: "Random", depth: 0, margin: 0, blunderChance: 1 },
  novice: { label: "Novice", depth: 2, margin: 4, blunderChance: 0.45 },
  easy: { label: "Easy", depth: 3, margin: 3, blunderChance: 0.3 },
  medium: { label: "Medium", depth: 3, margin: 2, blunderChance: 0.15 },
  hard: { label: "Hard", depth: 4, margin: 2, blunderChance: 0.05 },
  advanced: { label: "Advanced", depth: 4, margin: 1, blunderChance: 0.01 },
  expert: { label: "Expert", depth: 5, margin: 1, blunderChance: 0.03 }, //possibly switch to blunder 0.02 to get a slightly more even split between advanced and champion(0.29 and 0.21 over 0.38 and 0.11)
  champion: { label: "Champion", depth: 5, margin: 0, blunderChance: 0 },
};
export const DEFAULT_DIFFICULTY = "medium";
// The hint button's search: Advanced's depth, but always a best move (no
// blunders, no margin)
const HINT_LEVEL = { depth: DIFFICULTIES.advanced.depth, margin: 0, blunderChance: 0 };

// Play styles: how the AI scores a position (see evaluateBoard).
//   threatPenalty: fraction of a piece's value lost while it can be broken
//   approach:      bonus per square each piece is closer to the enemy Marble
//   attackMarble:  bonus while the enemy Marble can be broken next move
//   guard:         bonus per square each piece is closer to its own Marble
//   mistakeChance: chance of deliberately playing a weaker move: one scoring
//                  below its normal choices but within mistakeRange of the
//                  best (a Basalt is worth 4)
//   depthChange:   added to the difficulty's search depth (thinks less ahead)
//   patience:      moves without a piece broken before the AI gets impatient
//                  (see IMPATIENT); the game is drawn after DRAW_AFTER
//   drawDislike:   how much worse than an even position a draw is to it
export const STYLES = {
  casual: {
    label: "Casual",
    threatPenalty: 0,
    approach: 0,
    attackMarble: 0,
    guard: 0,
    mistakeChance: 0.3,
    mistakeRange: 6,
    depthChange: 0,
    patience: 50,
    drawDislike: 2,
  },
  balanced: {
    label: "Balanced",
    threatPenalty: 0.3,
    approach: 0,
    attackMarble: 0,
    guard: 0,
    mistakeChance: 0,
    mistakeRange: 0,
    depthChange: 0,
    patience: 40,
    drawDislike: 4,
  },
  defensive: {
    label: "Defensive",
    threatPenalty: 0.5,
    approach: 0,
    attackMarble: 0,
    guard: 0.5,
    mistakeChance: 0,
    mistakeRange: 0,
    depthChange: 0,
    patience: 60,
    drawDislike: 2,
  },
  aggressive: {
    label: "Aggressive",
    threatPenalty: 0.1,
    approach: 1,
    attackMarble: 25,
    guard: 0,
    mistakeChance: 0,
    mistakeRange: 0,
    depthChange: 0,
    patience: 20,
    drawDislike: 8,
  },
  reckless: {
    label: "Reckless",
    threatPenalty: 0,
    approach: 3,
    attackMarble: 60,
    guard: 0,
    mistakeChance: 0,
    mistakeRange: 0,
    depthChange: -1,
    patience: 0,
    drawDislike: 12,
  },
};
export const DEFAULT_STYLE = "balanced";

// Piece preferences, set per AI player.
//   value: how much the AI cares about having a piece of this kind, and about
//          breaking the opponent's (a Basalt is worth 4)
//   likes: bonus for moving a piece of this kind (negative: a dislike). It's
//          added to a move's score when choosing, so with Slate at 2 the AI
//          plays a Slate move over another move scoring up to 2 more.
export const PIECE_KINDS = {
  basalt: "Basalt",
  fallen: "Fallen Basalt",
  slate: "Slate",
  granite: "Granite",
  marble: "Marble",
};
export const DEFAULT_PREFERENCES = {
  value: { basalt: 4, fallen: 5, slate: 6, granite: 8, marble: 100 },
  likes: { basalt: 0, fallen: 0, slate: 0, granite: 0, marble: 0 },
};

const KIND_OF = {
  [pieceTypes.red]: "basalt",
  [pieceTypes.black]: "basalt",
  [pieceTypes.redReturn]: "fallen",
  [pieceTypes.blackReturn]: "fallen",
  [pieceTypes.redSlate]: "slate",
  [pieceTypes.blackSlate]: "slate",
  [pieceTypes.redGranite]: "granite",
  [pieceTypes.blackGranite]: "granite",
  [pieceTypes.redMarble]: "marble",
  [pieceTypes.blackMarble]: "marble",
};
export const pieceKind = (piece) => KIND_OF[piece];
// The AI gets impatient, as a player would when a game is going nowhere:
//   - after a style's `patience` moves without a piece broken, rising to
//     fully impatient by DRAW_AFTER (breaking a piece resets this)
//   - as the game runs long: from LONG_GAME.start turns, fully by .full
//     (trades don't reset this, so a trickle of them can't stall forever)
//   - as the board empties, when hunting the Marble becomes realistic: from
//     EMPTYING.start pieces broken, fully by .full
// The most impatient of the three counts. Fully impatient, its weights have
// moved all the way to these (where its own are less aggressive), it hunts
// the enemy Marble (see evaluateBoard), and a draw is worth `drawDislike`
// points less again.
const IMPATIENT = {
  threatPenalty: 0.1,
  approach: 1,
  attackMarble: 25,
  guard: 0,
  hunt: 2,
  drawDislike: 8,
};
const LONG_GAME = { start: 80, full: 200 };
const EMPTYING = { start: 10, full: 18 };
// Pieces on the board at the start of each mode's game (see MODES)
const startingPieces = {};
const piecesAtStart = (mode = "standard") =>
  (startingPieces[mode] ??= newGame(mode).board.flat().filter(Boolean).length);

const rising = (value, start, full) =>
  start >= full ? 0 : Math.min(1, Math.max(0, (value - start) / (full - start)));

// How impatient the AI is, 0 (not at all) to 1 (fully)
function impatience(state, patience) {
  let pieces = 0;
  for (const row of state.board) {
    for (const piece of row) if (piece) pieces++;
  }
  return Math.max(
    rising(state.turnsSinceEvent, patience, DRAW_AFTER),
    rising(state.turnNumber ?? 0, LONG_GAME.start, LONG_GAME.full),
    rising(piecesAtStart(state.mode) - pieces, EMPTYING.start, EMPTYING.full)
  );
}

// The style as played at this level of impatience
function impatientStyle(style, level) {
  if (level === 0) return style;
  const toward = (from, to) => from + (to - from) * level;
  return {
    ...style,
    threatPenalty: toward(
      style.threatPenalty,
      Math.min(style.threatPenalty, IMPATIENT.threatPenalty)
    ),
    approach: toward(style.approach, Math.max(style.approach, IMPATIENT.approach)),
    attackMarble: toward(
      style.attackMarble,
      Math.max(style.attackMarble, IMPATIENT.attackMarble)
    ),
    guard: toward(style.guard, Math.min(style.guard, IMPATIENT.guard)),
    hunt: IMPATIENT.hunt * level,
    drawDislike: style.drawDislike + IMPATIENT.drawDislike * level,
  };
}

const WIN = 1000;
const EPSILON = 1e-9;

// How promising a move looks before searching it: the value of the enemy
// piece it breaks (shattering the Marble highest, by `values`), else 0. A
// capture jumps an enemy piece; a falling/returning Basalt placed onto an
// enemy piece crushes it.
function capturedValue(state, [fromY, fromX, toY, toX], values) {
  const { board } = state;
  const enemy = opponent(normalize(board[fromY][fromX]));
  let victim = pieceTypes.none;
  if (Math.abs(toY - fromY) > 1 || Math.abs(toX - fromX) > 1) {
    victim = board[(toY + fromY) / 2][(toX + fromX) / 2];
  } else if (state.placeFrom) {
    victim = board[toY][toX];
  }
  return normalize(victim) === enemy ? values[KIND_OF[victim]] : 0;
}

// The moves, best-looking captures first (otherwise in their usual order).
// Alpha-beta gives the same scores in any order, but it prunes far more when
// it meets the best moves early, and captures usually are.
function orderedMoves(state, moves, values) {
  const keyed = moves.map((move) => [capturedValue(state, move, values), move]);
  if (keyed.every(([value]) => value === 0)) return moves;
  return keyed.sort((a, b) => b[0] - a[0]).map(([, move]) => move);
}

//TO DO: PROJECT END GAME

// Picks a move for `color` in `state` using minimax with alpha-beta
// pruning. Continuing a capture chain doesn't use up search depth.
export function computerMove(
  state,
  color,
  difficulty = DEFAULT_DIFFICULTY,
  styleName = DEFAULT_STYLE,
  random = Math.random,
  preferences = DEFAULT_PREFERENCES
) {
  // The style's weights (adjusted for impatience, which is fixed for the
  // whole search) plus this player's piece values, for evaluateBoard
  const base = STYLES[styleName];
  const style = {
    ...impatientStyle(base, impatience(state, base.patience)),
    values: preferences.value,
  };
  const { likes } = preferences;
  const mostLiked = Math.max(...Object.values(likes));
  // A difficulty's name, or its settings (as suggestMove passes)
  const level = typeof difficulty === "string" ? DIFFICULTIES[difficulty] : difficulty;
  const { margin, blunderChance } = level;
  const depth = Math.max(2, level.depth + style.depthChange);
  const moves = legalMoves(state);
  if (random() < blunderChance) {
    return moves[Math.floor(random() * moves.length)];
  }
  const mistake = random() < style.mistakeChance;
  const window = mistake ? Math.max(margin, style.mistakeRange) : margin;

  // Search each move. Scores above alpha are exact, so setting alpha just
  // below (best - window) gives exact scores for every move within the window
  // while still pruning the rest. Each move's score then gets the bonus for
  // the piece it moves (so alpha allows for the biggest bonus). Captures are
  // searched first, which prunes more, but `scored` keeps the moves' usual
  // order, so the random pick among equal moves is unaffected.
  const scored = new Array(moves.length);
  let best = -Infinity;
  for (const move of orderedMoves(state, moves, style.values)) {
    const next = applyMove(state, move);
    const liked = likes[pieceKind(state.board[move[0]][move[1]])];
    const value =
      minimax(
        next,
        next.turn === state.turn ? depth : depth - 1,
        color,
        style,
        best - window - mostLiked - EPSILON,
        Infinity
      ) + liked;
    scored[moves.indexOf(move)] = [move, value];
    best = Math.max(best, value);
  }

  // A mistake picks among moves worse than the normal choices; if there are
  // none in range, it plays normally.
  let candidates = [];
  if (mistake) {
    candidates = scored.filter(
      ([, value]) => value < best - margin && value >= best - window
    );
  }
  if (candidates.length === 0) {
    candidates = scored.filter(([, value]) => value >= best - margin);
  }
  return candidates[Math.floor(random() * candidates.length)][0];
}

// A suggested move ([fromY, fromX, toY, toX]) for the player to move, for the
// hint button: a best move by Advanced's search, Balanced style, default piece
// values. Mid-turn (a capture chain or fall), the next step of the turn.
export const suggestMove = (state, random = Math.random) =>
  computerMove(state, state.turn, HINT_LEVEL, DEFAULT_STYLE, random);

// Score of `state` from `color`'s point of view. `alpha` is the score the
// maximizing side is already guaranteed, `beta` the minimizing side's;
// once they cross, the remaining moves can't change the outcome.
function minimax(state, depth, color, style, alpha, beta) {
  const result = gameResult(state);
  if (result !== RESULT.playing) {
    if (result === RESULT.draw) return -style.drawDislike;
    // A sooner win (more depth left) scores higher, and a later loss less
    // badly, so the AI takes the quickest win and holds off a loss
    return result === color ? WIN + depth : -(WIN + depth);
  }
  if (depth <= 1) return evaluateBoard(state.board, color, style);

  const maximizing = state.turn === color;
  let best = maximizing ? -Infinity : Infinity;

  for (const move of orderedMoves(state, legalMoves(state), style.values)) {
    const next = applyMove(state, move);
    const value = minimax(
      next,
      next.turn === state.turn ? depth : depth - 1,
      color,
      style,
      alpha,
      beta
    );

    if (maximizing) {
      best = Math.max(best, value);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, value);
      beta = Math.min(beta, best);
    }
    if (alpha >= beta) break;
  }
  return best;
}

export function isThreatened(board, y, x, player) {
  const enemy = opponent(player);

  // Loop through adjacent tiles to find opponent pieces
  for (let i = Math.max(y - 1, 0); i < Math.min(y + 2, BOARD_SIZE); i++) {
    for (let j = Math.max(x - 1, 0); j < Math.min(x + 2, BOARD_SIZE); j++) {
      // If this is an opponent piece
      if (normalize(board[i][j]) === enemy) {
        // Get all moves for that piece
        for (const [toY, toX] of validMoves(board, i, j)) {
          // Check if this move is a jump
          if (Math.abs(toY - i) > 1 || Math.abs(toX - j) > 1) {
            // If the jumped piece is OUR piece at (y, x)
            if ((toY + i) / 2 === y && (toX + j) / 2 === x) {
              return true;
            }
          }
        }
      }
    }
  }

  return false;
}

const findPiece = (board, piece) => {
  for (let y = 0; y < BOARD_SIZE; y++) {
    const x = board[y].indexOf(piece);
    if (x !== -1) return [y, x];
  }
  return null;
};

// Squares between two positions, counting diagonal steps as one
const distance = ([y1, x1], y2, x2) =>
  Math.max(Math.abs(y1 - y2), Math.abs(x1 - x2));

// Filled by surveyBoard for evaluateBoard, which uses them straight away
// (reused rather than allocated for every position scored)
const mobility = new Int8Array(BOARD_SIZE * BOARD_SIZE); // moves per piece
const jumpedBy = new Int8Array(BOARD_SIZE * BOARD_SIZE); // colours jumping over it

// Works out every piece's moves once: how many it has (mobility), and which
// squares it can jump over (jumpedBy, a bit per colour: pieceTypes.red and
// .black are 1 and 2). A piece can be broken next move exactly when the
// other colour's bit is set on its square: what isThreatened finds, without
// working out each neighbour's moves again for every piece.
function surveyBoard(board) {
  jumpedBy.fill(0);
  for (let i = 0; i < BOARD_SIZE; i++) {
    for (let j = 0; j < BOARD_SIZE; j++) {
      const piece = board[i][j];
      if (!piece) continue;
      surveyed.y = i;
      surveyed.x = j;
      surveyed.side = normalize(piece);
      surveyed.count = 0;
      forEachMove(board, i, j, surveyMove);
      mobility[i * BOARD_SIZE + j] = surveyed.count;
    }
  }
}
// The piece surveyBoard is on, for surveyMove (one function for every piece,
// so scoring a position allocates nothing)
const surveyed = { y: 0, x: 0, side: 0, count: 0 };
function surveyMove(toY, toX, jump) {
  surveyed.count++;
  if (jump) {
    const overY = (toY + surveyed.y) / 2;
    const overX = (toX + surveyed.x) / 2;
    jumpedBy[overY * BOARD_SIZE + overX] |= surveyed.side;
  }
}

function evaluateBoard(board, color, style) {
  let score = 0;
  const enemy = opponent(color);
  const ownMarble = findPiece(board, marbleOf(color));
  const enemyMarble = findPiece(board, marbleOf(enemy));
  surveyBoard(board);
  // Whether the piece at (y, x) can be broken by `by` next move
  const breakable = (y, x, by) => (jumpedBy[y * BOARD_SIZE + x] & by) !== 0;

  // Pressure on the enemy Marble
  if (
    style.attackMarble &&
    enemyMarble &&
    breakable(enemyMarble[0], enemyMarble[1], color)
  ) {
    score += style.attackMarble;
  }

  let huntersNear = 0; // our pieces within two squares of the enemy Marble
  for (let i = 0; i < BOARD_SIZE; i++) {
    for (let j = 0; j < BOARD_SIZE; j++) {
      const piece = board[i][j];
      if (!piece) continue;
      const sign = normalize(piece) === color ? 1 : -1;
      let val = style.values[KIND_OF[piece]];

      // Bonus for mobility
      val += mobility[i * BOARD_SIZE + j] * 0.5;

      // Less likable if immediate danger
      if (sign === 1 && breakable(i, j, enemy)) {
        val -= val * style.threatPenalty;
      }

      // Positional pull: towards the enemy Marble and/or our own
      if (sign === 1 && piece !== marbleOf(color)) {
        if (style.hunt && enemyMarble && distance(enemyMarble, i, j) <= 2) {
          huntersNear++;
        }
        if (style.approach && enemyMarble) {
          val += (BOARD_SIZE - 1 - distance(enemyMarble, i, j)) * style.approach;
        }
        if (style.guard && ownMarble) {
          val += (BOARD_SIZE - 1 - distance(ownMarble, i, j)) * style.guard;
        }
      }
      score += val * sign;
    }
  }

  // Hunting the enemy Marble (when impatient): pieces closing in on it, and
  // fewer squares it could step to without being breakable there
  if (style.hunt && enemyMarble) {
    const trapped = 8 - safeSteps(board, enemyMarble[0], enemyMarble[1], enemy);
    score += (huntersNear + trapped) * style.hunt;
  }
  return score;
}

// Empty squares the Marble at (y, x) could step to where it couldn't be
// broken straight away (an edge or occupied square isn't an escape)
function safeSteps(board, y, x, color) {
  const marble = board[y][x];
  let safe = 0;
  board[y][x] = pieceTypes.none;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ny = y + dy;
      const nx = x + dx;
      if ((dy === 0 && dx === 0) || ny < 0 || nx < 0) continue;
      if (ny >= BOARD_SIZE || nx >= BOARD_SIZE || board[ny][nx]) continue;
      board[ny][nx] = marble;
      if (!isThreatened(board, ny, nx, color)) safe++;
      board[ny][nx] = pieceTypes.none;
    }
  }
  board[y][x] = marble; // the board is borrowed: put it back as it was
  return safe;
}
