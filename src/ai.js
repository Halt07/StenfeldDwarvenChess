import {
  BOARD_SIZE,
  RESULT,
  pieceTypes,
  normalize,
  opponent,
  validMoves,
  legalMoves,
  applyMove,
  gameResult,
} from "./rules.js";

const depth = 5;
const WIN = 1000;

//TO DO: ADD MULTIJUMP
//PROJECT END GAME
//FIX STRUCTURE TO ANALYZE PIECES, NOT THE WHOLE BOARD
//OPTIMIZE
//console.log = function () {};

// Picks the best move for `color` in `state` using minimax with alpha-beta
// pruning. Continuing a capture chain doesn't use up search depth.
export function computerMove(state, color) {
  const moves = legalMoves(state);
  let best = -Infinity;
  let bestMove = moves[0];

  for (const move of moves) {
    const next = applyMove(state, move);
    const value = minimax(
      next,
      next.turn === state.turn ? depth : depth - 1,
      color,
      best,
      Infinity
    );
    if (value > best) {
      best = value;
      bestMove = move;
    }
  }
  return bestMove;
}

// Score of `state` from `color`'s point of view. `alpha` is the score the
// maximizing side is already guaranteed, `beta` the minimizing side's;
// once they cross, the remaining moves can't change the outcome.
function minimax(state, depth, color, alpha, beta) {
  const result = gameResult(state);
  if (result !== RESULT.playing) {
    if (result === RESULT.draw) return 0;
    return result === color ? WIN : -WIN;
  }
  if (depth <= 1) return evaluateBoard(state.board, color);

  const maximizing = state.turn === color;
  let best = maximizing ? -Infinity : Infinity;

  for (const move of legalMoves(state)) {
    const next = applyMove(state, move);
    const value = minimax(
      next,
      next.turn === state.turn ? depth : depth - 1,
      color,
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

function evaluateBoard(board, color) {
  let score = 0;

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
        val -= val * 0.3;
      }
      score += val * sign;
    }
  }
  return score;
}
