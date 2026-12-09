import {
  BOARD_SIZE,
  RESULT,
  pieceTypes,
  normalize,
  opponent,
  marbleOf,
  validMoves,
  legalMoves,
  applyMove,
  gameResult,
} from "./rules.js";

// Difficulty levels.
//   depth:         how many turns ahead the AI searches
//   margin:        picks at random among moves scoring within this much of
//                  the best (a Basalt is worth 4), so it isn't predictable
//   blunderChance: chance of ignoring the search and playing a random move
export const DIFFICULTIES = {
  easy: { label: "Easy", depth: 2, margin: 3, blunderChance: 0.4 },
  medium: { label: "Medium", depth: 3, margin: 2, blunderChance: 0.1 },
  hard: { label: "Hard", depth: 4, margin: 1, blunderChance: 0 },
  expert: { label: "Expert", depth: 5, margin: 0, blunderChance: 0 },
};
export const DEFAULT_DIFFICULTY = "medium";

// Play styles: how the AI scores a position (see evaluateBoard).
//   threatPenalty: fraction of a piece's value lost while it can be broken
//   approach:      bonus per square each piece is closer to the enemy Marble
//   attackMarble:  bonus while the enemy Marble can be broken next move
//   guard:         bonus per square each piece is closer to its own Marble
//   mistakeChance: chance of deliberately playing a weaker move: one scoring
//                  below its normal choices but within mistakeRange of the
//                  best (a Basalt is worth 4)
//   depthChange:   added to the difficulty's search depth (thinks less ahead)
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
  },
};
export const DEFAULT_STYLE = "balanced";
const WIN = 1000;
const EPSILON = 1e-9;

//TO DO: ADD MULTIJUMP
//PROJECT END GAME
//FIX STRUCTURE TO ANALYZE PIECES, NOT THE WHOLE BOARD
//OPTIMIZE
//console.log = function () {};

// Picks a move for `color` in `state` using minimax with alpha-beta
// pruning. Continuing a capture chain doesn't use up search depth.
export function computerMove(
  state,
  color,
  difficulty = DEFAULT_DIFFICULTY,
  styleName = DEFAULT_STYLE,
  random = Math.random
) {
  const style = STYLES[styleName];
  const { margin, blunderChance } = DIFFICULTIES[difficulty];
  const depth = Math.max(2, DIFFICULTIES[difficulty].depth + style.depthChange);
  const moves = legalMoves(state);
  if (random() < blunderChance) {
    return moves[Math.floor(random() * moves.length)];
  }
  const mistake = random() < style.mistakeChance;
  const window = mistake ? Math.max(margin, style.mistakeRange) : margin;

  // Search each move. Scores above alpha are exact, so setting alpha just
  // below (best - window) gives exact scores for every move within the window
  // while still pruning the rest.
  const scored = [];
  let best = -Infinity;
  for (const move of moves) {
    const next = applyMove(state, move);
    const value = minimax(
      next,
      next.turn === state.turn ? depth : depth - 1,
      color,
      style,
      best - window - EPSILON,
      Infinity
    );
    scored.push([move, value]);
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

// Score of `state` from `color`'s point of view. `alpha` is the score the
// maximizing side is already guaranteed, `beta` the minimizing side's;
// once they cross, the remaining moves can't change the outcome.
function minimax(state, depth, color, style, alpha, beta) {
  const result = gameResult(state);
  if (result !== RESULT.playing) {
    if (result === RESULT.draw) return 0;
    return result === color ? WIN : -WIN;
  }
  if (depth <= 1) return evaluateBoard(state.board, color, style);

  const maximizing = state.turn === color;
  let best = maximizing ? -Infinity : Infinity;

  for (const move of legalMoves(state)) {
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

function evaluateBoard(board, color, style) {
  let score = 0;
  const enemy = opponent(color);
  const ownMarble = findPiece(board, marbleOf(color));
  const enemyMarble = findPiece(board, marbleOf(enemy));

  // Pressure on the enemy Marble
  if (
    style.attackMarble &&
    enemyMarble &&
    isThreatened(board, enemyMarble[0], enemyMarble[1], enemy)
  ) {
    score += style.attackMarble;
  }

  for (let i = 0; i < BOARD_SIZE; i++) {
    for (let j = 0; j < BOARD_SIZE; j++) {
      const piece = board[i][j];
      if (!piece) continue;
      const sign = normalize(piece) === color ? 1 : -1;
      let val;

      switch (piece) {
        case pieceTypes.redMarble:
        case pieceTypes.blackMarble:
          val = 100;
          break;
        case pieceTypes.redSlate:
        case pieceTypes.blackSlate:
          val = 5;
          break;
        case pieceTypes.redGranite:
        case pieceTypes.blackGranite:
          val = 8;
          break;
        case pieceTypes.redReturn:
        case pieceTypes.blackReturn:
          val = 6;
          break;
        default:
          val = 4;
          break;
      }

      // Bonus for mobility
      val += validMoves(board, i, j).length * 0.5;

      // Less likable if immediate danger
      if (sign === 1 && isThreatened(board, i, j, color)) {
        val -= val * style.threatPenalty;
      }

      // Positional pull: towards the enemy Marble and/or our own
      if (sign === 1 && piece !== marbleOf(color)) {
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
  return score;
}
