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
  DRAW_AFTER,
} from "./rules.js";

// Difficulty levels.
//   depth:         how many turns ahead the AI searches
//   margin:        picks at random among moves scoring within this much of
//                  the best (a Basalt is worth 4), so it isn't predictable
//   blunderChance: chance of ignoring the search and playing a random move
export const DIFFICULTIES = {
  easy: { label: "Easy", depth: 2, margin: 3, blunderChance: 0.4 },
  medium: { label: "Medium", depth: 3, margin: 2, blunderChance: 0.1 },
  hard: { label: "Hard", depth: 4, margin: 1, blunderChance: 0.01 },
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
  value: { basalt: 4, fallen: 6, slate: 5, granite: 8, marble: 100 },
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
// Once a game has gone a style's `patience` moves without a piece broken, the
// AI gets steadily more impatient, as a player would when a game is going
// nowhere: by DRAW_AFTER moves its weights have moved all the way to these
// (where its own are less aggressive), and a draw is worth `drawDislike`
// points less again. Breaking a piece resets the count and it calms down.
const IMPATIENT = {
  threatPenalty: 0.1,
  approach: 1,
  attackMarble: 25,
  guard: 0,
  drawDislike: 8,
};

// How impatient the AI is, 0 (not at all) to 1 (fully)
const impatience = (turnsSinceEvent, patience) =>
  patience >= DRAW_AFTER
    ? 0
    : Math.min(
        1,
        Math.max(0, (turnsSinceEvent - patience) / (DRAW_AFTER - patience))
      );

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
    drawDislike: style.drawDislike + IMPATIENT.drawDislike * level,
  };
}

const WIN = 1000;
const EPSILON = 1e-9;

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
    ...impatientStyle(base, impatience(state.turnsSinceEvent, base.patience)),
    values: preferences.value,
  };
  const { likes } = preferences;
  const mostLiked = Math.max(...Object.values(likes));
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
  // while still pruning the rest. Each move's score then gets the bonus for
  // the piece it moves (so alpha allows for the biggest bonus).
  const scored = [];
  let best = -Infinity;
  for (const move of moves) {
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
    if (result === RESULT.draw) return -style.drawDislike;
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
      let val = style.values[KIND_OF[piece]];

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
