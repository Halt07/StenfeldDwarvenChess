import {
  copy,
  validMoves,
  normalize,
  print_board,
  isMultiJump,
  boardPieces,
} from "./index.js";

var depth = 3;

const pieceTypes = {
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

//TO DO: ADD MULTIJUMP
//PROJECT END GAME
//FIX STRUCTURE TO ANALYZE PIECES, NOT THE WHOLE BOARD
//OPTIMIZE
//console.log = function () {};
// Random AI to test AI movement
export function computerMove(validMoves, copyBoard, color) {
  let redList = extractColor(1, copyBoard);
  let blackList = extractColor(2, copyBoard);

  let max = true;
  let minmaxValue = max === true ? -1000 : 1000;
  let move = validMoves[0];

  validMoves.forEach((element) => {
    let board = copy(copyBoard);

    let updatedSet = updateBoard(
      element[0],
      element[1],
      element[2],
      element[3],
      board
    );

    let newBoard = updatedSet[0];
    let multijump = updatedSet[1];

    let value;

    if (multijump) {
      value = minimax(
        copy(newBoard),
        redList,
        blackList,
        depth,
        color,
        true,
        minmaxValue,
        [true, element[2], element[3]]
      );
    } else {
      value = minimax(
        copy(newBoard),
        redList,
        blackList,
        depth - 1,
        color,
        false,
        minmaxValue,
        [false]
      );
    }

    if (value > minmaxValue) {
      minmaxValue = value;
      move = element;
    }
  });
  return move;
}

function extractColor(color, board) {
  let list = [];
  for (let i = 0; i < boardPieces; i++) {
    for (let j = 0; j < boardPieces; j++) {
      let piece = board[i][j];
      if (piece === color) {
        list.push([i, j]);
      }
    }
  }
  return list;
}

function minimax(
  board,
  redList,
  blackList,
  depth,
  color,
  max,
  valueAbove,
  currentlyMultijump
) {
  if (depth === 1) {
    return evaluateBoard(board, color);
  } else {
    let maxNext = max === true ? false : true;
    //loop through each move in valid list
    //track min / max
    //alpha beta
    //return min/max number
    let oppositeColor = color === 1 ? 2 : 1;
    let moves = [];
    if (currentlyMultijump.length > 1) {
      let checkmoves = validMoves(
        max === true ? color : oppositeColor,
        currentlyMultijump[1],
        currentlyMultijump[2],
        board,
        true
      );
      checkmoves.forEach((element) =>
        moves.push([
          currentlyMultijump[1],
          currentlyMultijump[2],
          element[0],
          element[1],
        ])
      );
    } else {
      moves = allMoves(
        board,
        redList,
        blackList,
        max === true ? color : oppositeColor
      );
      if (moves.length === 0) {
        return max === true ? -1000 : 1000;
      }
    }

    let minmaxValue = max === true ? -1000 : 1000;
    moves.forEach((element) => {
      let updatedSet = updateBoard(
        element[0],
        element[1],
        element[2],
        element[3],
        copy(board)
      ); //element; use new projected board and pass down
      //MODIFY REDLIST AND BLACKLIST

      //multijump
      let newBoard = updatedSet[0];
      let multijump = updatedSet[1];
      let value;

      if (multijump) {
        value = minimax(
          newBoard,
          redList,
          blackList,
          depth,
          color,
          max,
          minmaxValue,
          [true, element[2], element[3]]
        );
      } else {
        value = minimax(
          newBoard,
          redList,
          blackList,
          depth - 1,
          color,
          maxNext,
          minmaxValue,
          [false]
        );
      }
      //use one less depth, new board, opposite minmax

      //depending on if min or max, set minmaxValue to if the value is less or greater
      minmaxValue =
        max === true
          ? value > minmaxValue
            ? value
            : minmaxValue
          : value < minmaxValue
          ? value
          : minmaxValue;
      //alpha beta pruning
      if (max) {
        if (minmaxValue > valueAbove) {
          return minmaxValue;
        }
      } else {
        if (minmaxValue < valueAbove) {
          return minmaxValue;
        }
      }
    });
    return minmaxValue;
  }
}

export function isThreatened(board, y, x, player) {
  const opponent = player === 1 ? 2 : 1;

  // Loop through adjacadjacent tiles to find opponent pieces
  for (let i = Math.max(y - 1, 0); i < Math.min(y + 2, board.length); i++) {
    for (let j = Math.max(x - 1, 0); j < Math.min(x + 2, board.length); j++) {
      // If this is an opponent piece
      if (normalize(board[i][j]) === opponent) {
        // Get all moves for that piece
        let moves = validMoves(board[i][j], i, j, board, false);

        for (let move of moves) {
          let [toY, toX] = move;

          // Check if this move is a jump
          if (Math.abs(toY - i) > 1 || Math.abs(toX - j) > 1) {
            let midY = (toY + i) / 2;
            let midX = (toX + j) / 2;

            // If the jumped piece is OUR piece at (y, x)
            if (midY === y && midX === x) {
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
  var score = 0;

  let i,
    j,
    piece,
    sign,
    val = 0;
  for (i = 0; i < boardPieces; i++) {
    for (j = 0; j < boardPieces; j++) {
      piece = board[i][j];
      if (!piece) continue;
      // sign = piece % 2 === color % 2 ? 1 : -1;
      // val = piece > 2 ? 5 : 3;
      // score += val * sign;
      sign = normalize(piece) === color ? 1 : -1;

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
      let moves = validMoves(piece, i, j, board, false).length;
      val += moves * 0.5;

      // Less likable if immediate danger

      if (sign === 1 && isThreatened(board, i, j, color)) {
        val -= val * 0.3;
      }
      score += val * sign;
    }
  }
  return score;
}
/*
function allMoves(board, redList, blackList, color) {
  let allMovesList = [];
  let list = color === 1 ? redList : blackList;
  list.forEach((element) => {
    let toMove = validMoves(
      board[element[0]][element[1]],
      element[0],
      element[1],
      board,
      false
    );
    toMove.forEach((element2) =>
      allMovesList.push([element[0], element[1], element2[0], element2[1]])
    );
  });
  return allMovesList;
}
*/

const allMoves = (board, redList, blackList, color) => {
  let allMovesList = [];
  for (let i = 0; i < board.length; i++) {
    for (let j = 0; j < board.length; j++) {
      if (normalize(board[i][j]) === color) {
        let toMove = validMoves(board[i][j], i, j, board, false);
        toMove.forEach((element) =>
          allMovesList.push([i, j, element[0], element[1]])
        );
      }
    }
  }
  return allMovesList;
};

function updateBoard(fromY, fromX, toY, toX, oldboard) {
  let board = copy(oldboard);
  //removes old piece
  let piece = board[fromY][fromX];
  board[fromY][fromX] = pieceTypes.none;
  //checks for promotions (must mirror updateBoard in index.js)
  const lastRow = toY === boardPieces - 1 || toY === 0;
  if (lastRow && (piece < 3 || piece > 8)) {
    // Basalt falls (+8) / Fallen Basalt returns (-8), placed beside the
    // landing square; if neither side is free the piece is lost.
    const newPiece = piece < 3 ? piece + 8 : piece - 8;
    if (toX + 1 < boardPieces && board[toY][toX + 1] === 0) {
      board[toY][toX + 1] = newPiece;
    } else if (toX - 1 >= 0 && board[toY][toX - 1] === 0) {
      board[toY][toX - 1] = newPiece;
    }
  } else {
    board[toY][toX] = piece;
  }

  //checks for jumps
  if (Math.abs(toY - fromY) > 1) {
    board[(toY + fromY) / 2][(toX + fromX) / 2] = 0;
  }

  //checks for multijump
  let multijump = isMultiJump(piece, fromX, fromY, toX, toY, board);

  return [board, multijump];
}
