import p5 from "p5";
import { computerMove } from "./ai.js";

/* GLOBAL VARIABLES */

let squareSize = 80; // 60
let pieceSize = 60; // 45
export const boardPieces = 9;
let boardSize = boardPieces * squareSize;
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

// var aiColor = pieceTypes.black; // set AI to black pieces
let aiColor = pieceTypes.none; // disable AI

let board;
let selected;
let validList;
let turn, turnsSinceEvent;
let multijump;
let button;
let button2;
let justCaptured = false; //Keep track of presence in a capture chain to prevent friendly jumps mid capture move
const kingCorners = new Array(10);

for (var i = 0; i < 10; i++) {
  let theta = ((-18 + 36 * i) * Math.PI) / 180;
  var scale = i % 2 === 0 ? 2 : 5;
  kingCorners[i] = [
    Math.cos(theta) / scale,
    Math.sin(theta) / scale,
  ];
}

const slateCorners = new Array(3);

for (var i = 0; i < 3; i++) {
  let theta = ((30 + 120 * i) * Math.PI) / 180;
  var scale = 2;
  slateCorners[i] = [
    Math.cos(theta) / scale,
    Math.sin(theta) / scale,
  ];
}

const graniteCorners = new Array(4);

for (var i = 0; i < 4; i++) {
  let theta = ((-90 + 90 * i) * Math.PI) / 180;
  var scale = i % 2 === 0 ? 2 : 5;
  graniteCorners[i] = [
    Math.cos(theta) / scale,
    Math.sin(theta) / scale,
  ];
}

const returnCorners = new Array(5);

for (var i = 0; i < 5; i++) {
  let theta = ((-90 + 72 * i) * Math.PI) / 180;
  var scale = 5;
  returnCorners[i] = [
    Math.cos(theta) / scale,
    Math.sin(theta) / scale,
  ];
}

let curWindowWidth, curWindowHeight;

export const print_board = (boardPrint) => {
  console.log("Board:");
  var i, j, row, p;
  for (i = 0; i < boardPieces; i++) {
    row = "";
    for (j = 0; j < boardPieces; j++) {
      p = boardPrint[i][j];
      if (p === 0) row += "case";
      else row += String(p) + " ";
    }
    console.log(row);
  }
};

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
export const isKing = (a) => a > 2;

const bounds = (nX, nY, x, y) => {
  return (
    x + nX < boardPieces && //
    x + nX >= 0 && //
    y + nY < boardPieces && //
    y + nY >= 0
  ); //
};
const contains = (a, obj) => {
  return JSON.stringify(a).includes(JSON.stringify(obj));
};

const convert = (pieceX, pieceY, list) => {
  let out = [];
  list.forEach((element) => out.push([pieceY, pieceX, element[0], element[1]]));
  return out;
};
export const copy = (array) => {
  return JSON.parse(JSON.stringify(array));
};

export function validMoves(piece, y, x, board, jump) {
  let valid = [];
  if (piece === 2) {
    //red
    projectDiagonal(1, 1, x, y, piece, jump, valid, board);
    projectDiagonal(-1, 1, x, y, piece, jump, valid, board);
  } else if (piece === 1) {
    //black
    projectDiagonal(1, -1, x, y, piece, jump, valid, board);
    projectDiagonal(-1, -1, x, y, piece, jump, valid, board);
  } else if (piece === 3 || piece === 4) {
    //marble
    projectDiagonal(1, 1, x, y, piece, jump, valid, board);
    projectDiagonal(-1, 1, x, y, piece, jump, valid, board);
    projectDiagonal(1, -1, x, y, piece, jump, valid, board);
    projectDiagonal(-1, -1, x, y, piece, jump, valid, board);
    projectDiagonal(1, 0, x, y, piece, jump, valid, board);
    projectDiagonal(-1, 0, x, y, piece, jump, valid, board);
    projectDiagonal(0, 1, x, y, piece, jump, valid, board);
    projectDiagonal(0, -1, x, y, piece, jump, valid, board);
  } else if (piece === 5 || piece === 6) {
    //slate
    projectDiagonalJump(1, 1, x, y, piece, jump, valid, board);
    projectDiagonalJump(-1, 1, x, y, piece, jump, valid, board);
    projectDiagonalJump(1, -1, x, y, piece, jump, valid, board);
    projectDiagonalJump(-1, -1, x, y, piece, jump, valid, board);
  } else if (piece === 7 || piece === 8) {
    //granite
    projectDiagonalAttack(1, 1, x, y, piece, valid, board);
    projectDiagonalAttack(-1, 1, x, y, piece, valid, board);
    projectDiagonalAttack(1, -1, x, y, piece, valid, board);
    projectDiagonalAttack(-1, -1, x, y, piece, valid, board);
    projectDiagonal(1, 0, x, y, piece, jump, valid, board);
    projectDiagonal(-1, 0, x, y, piece, jump, valid, board);
    projectDiagonal(0, 1, x, y, piece, jump, valid, board);
    projectDiagonal(0, -1, x, y, piece, jump, valid, board);
  } else if (piece === 9) {
    //red returns
    projectDiagonal(1, 1, x, y, piece, jump, valid, board);
    projectDiagonal(-1, 1, x, y, piece, jump, valid, board);
  } else if (piece === 10) {
    //black returns
    projectDiagonal(1, -1, x, y, piece, jump, valid, board);
    projectDiagonal(-1, -1, x, y, piece, jump, valid, board);
  }
  return valid;
}

//projects moves on one diagonal
const projectDiagonal = (nX, nY, x, y, piece, jump, valid, board) => {
  if (!bounds(nX, nY, x, y)) return;

  let nPiece = board[y + nY][x + nX];
  if (nPiece === 0 && !jump) {
    valid.push([y + nY, x + nX]);
  } else if (
    nPiece !== 0 && //
    !comparePieces(nPiece, piece) && //
    bounds(nX * 2, nY * 2, x, y) && //
    board[y + nY * 2][x + nX * 2] === 0
  ) {
    valid.push([y + nY * 2, x + nX * 2]);
  }
};

//projects moves on one diagonal
const projectDiagonalJump = (nX, nY, x, y, piece, jump, valid, board) => {
  if (!bounds(nX, nY, x, y)) return;

  let nPiece = board[y + nY][x + nX];
  if (nPiece === 0 && !jump) {
    valid.push([y + nY, x + nX]);
  } else if (
    nPiece !== 0 && //
    bounds(nX * 2, nY * 2, x, y) && //
    board[y + nY * 2][x + nX * 2] === 0
  ) {
    if (
      !comparePieces(nPiece, piece) ||
      (comparePieces(nPiece, piece) && !justCaptured)
    )
      //prevent friendly jumps if in a capture chain
      valid.push([y + nY * 2, x + nX * 2]);
  }
};

//projects moves on one diagonal only to attack
const projectDiagonalAttack = (nX, nY, x, y, piece, valid, board) => {
  if (!bounds(nX, nY, x, y)) return;

  let nPiece = board[y + nY][x + nX];
  if (
    nPiece !== 0 && //
    !comparePieces(nPiece, piece) && //
    bounds(nX * 2, nY * 2, x, y) && //
    board[y + nY * 2][x + nX * 2] === 0
  ) {
    valid.push([y + nY * 2, x + nX * 2]);
  }
};
// does a jump move if possible, and returns whether
// it's a multijump
export const isMultiJump = (
  piece,
  fromX,
  fromY,
  toX,
  toY,
  board,
  blockMultiJump
) => {
  // this is a jump
  if (
    (Math.abs(toY - fromY) > 1 || Math.abs(toX - fromX) > 1) &&
    !blockMultiJump
  ) {
    justCaptured = true;
    validList = validMoves(piece, toY, toX, board, true);
    if (validList.length > 0) {
      return true;
    }
  }
  return false;
};

//SKETCH FUNCTION
let sketch = function (p) {
  /* RESET AND DRAWING FUNCTIONS */

  p.setup = () => {
    curWindowWidth = window.innerWidth;
    curWindowHeight = window.innerHeight;

    button = p.createButton("Reset");
    button.position(
      boardSize / 2 + squareSize / 4,
      boardSize + 2.5 * squareSize
    );
    button.size(200, 80);
    button.style("font-family", "Bodoni");
    button.style("font-size", "48px");
    button.mousePressed(reset);

    button2 = p.createButton("AI Off");
    button2.position(
      boardSize / 2 - 2.5 * squareSize,
      boardSize + 2.5 * squareSize
    );
    button2.size(200, 80);
    button2.style("background-color", "crimson");
    button2.style("font-family", "Bodoni");
    button2.style("font-size", "48px");
    button2.mousePressed(swapColor);

    p.noLoop(); // only redraw when something changes
    reset();
  };

  const swapColor = () => {
    console.log("Swapping AI mode");
    if (aiColor === pieceTypes.black) {
      button2.html("AI Off");
      button2.style("background-color", "crimson");
      aiColor = pieceTypes.none;
    } else {
      button2.html("AI On");
      button2.style("background-color", "chartreuse");
      aiColor = pieceTypes.black;
    }
    reset();
  };

  const reset = () => {
    console.log("Resetting Game");
    // initialize game
    if (aiColor !== pieceTypes.red) {
      board = [
        [6, 0, 8, 0, 4, 0, 8, 0, 6],
        [0, 2, 0, 2, 0, 2, 0, 2, 0],
        [8, 0, 2, 0, 2, 0, 2, 0, 8],
        [0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 0, 0],
        [7, 0, 1, 0, 1, 0, 1, 0, 7],
        [0, 1, 0, 1, 0, 1, 0, 1, 0],
        [5, 0, 7, 0, 3, 0, 7, 0, 5],
      ];
    } else {
      board = [
        [5, 0, 7, 0, 1, 0, 7, 0, 5],
        [0, 1, 0, 1, 0, 1, 0, 1, 0],
        [7, 0, 1, 0, 1, 0, 1, 0, 7],
        [0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 0, 0],
        [8, 0, 2, 0, 2, 0, 2, 0, 8],
        [0, 2, 0, 2, 0, 2, 0, 2, 0],
        [6, 0, 8, 0, 2, 0, 8, 0, 6],
      ];
    }

    selected = null;
    validList = [];
    turn = 1;
    turnsSinceEvent = 0;
    multijump = false;

    p.createCanvas(boardSize + squareSize * 3.5, boardSize);
    p.stroke("black");
    p.square(1, 1, boardSize - 2);
    p.noStroke();
    if (turn === aiColor) moveAI(allMoves(turn));

    updateStatus();
    p.redraw();
  };

  const drawBoard = (x, y) => {
    if (contains(validList, [y, x])) {
      p.fill(0, 0, 128);
    } else if ((x + y) % 2 === 0) {
      p.fill(0x80);
    } else {
      p.fill(0xff);
    }
    p.rect(
      x * squareSize + (x === 0 ? (x === boardPieces - 1 ? -1 : 1) : 0),
      y * squareSize + (y === 0 ? (y === boardPieces - 1 ? -1 : 1) : 0),
      squareSize - (x === 0 || x === boardPieces - 1 ? 1 : 0),
      squareSize - (y === 0 || y === boardPieces - 1 ? 1 : 0)
    );
    // Grid coordinates
    if ((x + y) % 2 === 0 || contains(validList, [y, x])) {
      p.fill(0xff);
    } else {
      p.fill(0x80);
    }
    if(x === 0){
      p.text(9 - y,1, (y+1) * squareSize - (squareSize / 2 - 6))
    }
    if(y === boardPieces - 1){
      p.text(String.fromCharCode(65 + x), x * squareSize + (squareSize / 2 - 6), (y+1) * squareSize - 1)
    }
  };

  // Finds a piece on the board and draws it
  const findAndDrawPiece = (x, y) => {
    const piece = board[y][x];
    drawPiece(x, y, piece);
  };

  // Draws the given piece at the coordinates provided in relation to squareSize
  const drawPiece = (x, y, piece) => {
    const [selectedX, selectedY] = selected || [];
    if (selectedX === x && selectedY === y) {
      p.stroke(0xff);
      p.strokeWeight(5); // 3
    }
    if (comparePieces(pieceTypes.red, piece)) {
      p.fill(0xff, 0x20, 0x20);
    } else if (comparePieces(pieceTypes.black, piece)) {
      p.fill(0x00, 0x00, 0x00);
    }
    if (piece !== pieceTypes.none) {
      // regular piece
      p.circle(
        x * squareSize + squareSize / 2,
        y * squareSize + squareSize / 2,
        pieceSize
      );

      // king piece
      if (piece > 2 && piece < 5) {
        p.fill(0xff);
        let offsetX = x * squareSize + squareSize / 2;
        let offsetY = y * squareSize + squareSize / 2;

        p.beginShape();
        for (var i = 0; i < 10; i++)
          p.vertex(kingCorners[i][0] * pieceSize + offsetX, kingCorners[i][1] * pieceSize + offsetY);
        p.endShape(p.CLOSE);
      }

      // slate piece
      if (piece > 4 && piece < 7) {
        p.fill(0xff);
        let offsetX = x * squareSize + squareSize / 2;
        let offsetY = y * squareSize + squareSize / 2;

        p.beginShape();
        for (var i = 0; i < 3; i++)
          p.vertex(slateCorners[i][0] * pieceSize + offsetX, slateCorners[i][1] * pieceSize + offsetY);
        p.endShape(p.CLOSE);
      }

      // granite piece
      if (piece > 6 && piece < 9) {
        p.fill(0xff);
        let offsetX = x * squareSize + squareSize / 2;
        let offsetY = y * squareSize + squareSize / 2;

        p.beginShape();
        for (var i = 0; i < 4; i++)
          p.vertex(
            graniteCorners[i][0] * pieceSize + offsetX,
            graniteCorners[i][1] * pieceSize + offsetY
          );
        p.endShape(p.CLOSE);
      }

      // return piece
      if (piece > 8) {
        p.fill(0xff);
        let offsetX = x * squareSize + squareSize / 2;
        let offsetY = y * squareSize + squareSize / 2;

        p.beginShape();
        for (var i = 0; i < 5; i++)
          p.vertex(
            returnCorners[i][0] * pieceSize + offsetX,
            returnCorners[i][1] * pieceSize + offsetY
          );
        p.endShape(p.CLOSE);
      }
    }
    p.noStroke();
  };

  const updateStatus = () => {
    let status;
    let gameState = getGameState();
    if (gameState !== 0) {
      if (gameState === 1) status = "Red Wins!";
      else if (gameState === 2) status = "Black Wins";
      else if (gameState === 3) status = "Draw Game";
    } else if (turn === 1) status = "Red to move.";
    else status = "Black to move.";

    document.getElementById("status").innerHTML = status;
  };

  p.windowResized = () => {
    if (
      curWindowWidth !== window.innerWidth ||
      curWindowHeight !== window.innerHeight
    ) {
      p.clear();
      curWindowWidth = window.innerWidth;
      curWindowHeight = window.innerHeight;
      var minDim = Math.min(curWindowWidth, curWindowHeight);
      squareSize = (2 * minDim) / 3 / 8;
      pieceSize = (squareSize * 3) / 4;
      boardSize = boardPieces * squareSize;
      button.position(
        boardSize / 2 + squareSize / 4,
        boardSize + 2 * squareSize
      );
      button2.position(
        boardSize / 2 - squareSize * 2.5,
        boardSize + 2 * squareSize
      );
      p.redraw();
    }
  };

  p.draw = () => {
    for (let x = 0; x < boardPieces; x++) {
      for (let y = 0; y < boardPieces; y++) {
        drawBoard(x, y);
        findAndDrawPiece(x, y);
      }
    }

    // Draw piece key
    const pieceKey = [
      [pieceTypes.red, "Basalt", " Move: Diagonal Forward\n Break: Diagonal Forward\n Fall: Reach end of board"],
      [pieceTypes.blackReturn, "Basalt(Fallen)", " Move: Diagonal Backward\n Break: Diagonal Backward"],
      [pieceTypes.redSlate, "Slate", " Move: All Diagonals\n Break: All Diagonals\n Stenskred: Jump friendly piece"],
      [pieceTypes.blackGranite, "Granite", " Move: Orthogonally\n Break: All Directions"],
      [pieceTypes.redMarble, "Marble", " Move: All Directions\n Break: All Directions"],
    ];
    for (let y = 0; y < 5; y++) {
      drawPiece(boardPieces, y, pieceKey[y][0]);
      p.fill("black");
      p.textSize(20);
      p.text(
        pieceKey[y][1],
        (boardPieces + 1) * squareSize,
        (y + 1) * squareSize - (squareSize / 3 * 2)
      );
      p.textSize(14);
      p.text(
        pieceKey[y][2],
        (boardPieces + 1) * squareSize,
        (y + 1) * squareSize - (squareSize / 16 * 7)
      );
    }

    //Instructions
    p.textSize(20);
      p.text(
        "Objective:",
        (boardPieces + 0.1) * squareSize,
        6 * squareSize - (squareSize / 3 * 2)
      );
      p.textSize(18);
      p.text(
        "Shatter your opponent's Marble.",
        (boardPieces + 0.2) * squareSize,
        6 * squareSize - (squareSize / 5 * 2)
      );
      p.textSize(20);
      p.text(
        "How:",
        (boardPieces + 0.1) * squareSize,
        6.7 * squareSize - (squareSize / 3 * 2)
      );
      p.textSize(18);
      p.text(
        "Break opponent pieces by\njumping over them.",
        (boardPieces + 0.2) * squareSize,
        6.7 * squareSize - (squareSize / 5 * 2)
      );
  };

  /* PLAYING THE GAME */

  p.mousePressed = () => {
    const x = p.floor(p.mouseX / squareSize);
    const y = p.floor(p.mouseY / squareSize);
    if (getGameState() !== 0) return;
    if (y < 0 || y >= boardPieces || x < 0 || x >= boardPieces) return;

    if (board[y][x] === pieceTypes.none) {
      //square selected is empty
      if (!selected) return;

      // check if selected position is located in validList
      let list = [y, x]; // x and y of where to go to
      if (contains(validList, list)) {
        var [selectedX, selectedY] = selected;
        movePiece(selectedX, selectedY, x, y);
      } else if (!multijump) {
        //deselect selection
        selected = null;
        validList = [];
      }
    } else {
      if (normalize(board[y][x]) === turn && !multijump) {
        selected = [x, y];
        validList = validMoves(board[y][x], y, x, board, false);
      } else if (!multijump) {
        selected = null;
        validList = [];
      }
    }

    updateStatus();
    p.redraw();
  };

  const movePiece = (fromX, fromY, toX, toY) => {
    selected = [fromX, fromY];
    const piece = board[fromY][fromX]; // color
    turnsSinceEvent++;
    //checks if its a jump
    const friendlyJumpOrShatter = updateBoard(fromX, fromY, toX, toY);
    //breaks if multi jump and not a friendly jump. Needs to jump again!
    multijump = isMultiJump(
      piece,
      fromX,
      fromY,
      toX,
      toY,
      board,
      friendlyJumpOrShatter
    );
    if (multijump) {
      selected = [toX, toY];
      if (turn === aiColor) moveAI(convert(toX, toY, validList));
      p.redraw();
      return;
    }

    //Reset friendly jump preventor after finishing a capturing jump/multijump
    justCaptured = false;
    //print_board(board);
    turn = changeTurn(turn);
    // check for win/lose/draw
    let gameState = getGameState();
    if (gameState !== 0) {
      p.redraw();
      return;
    }

    if (turn === aiColor) setTimeout(() => moveAI(allMoves(turn)), 1);
    selected = null;
    p.redraw();
    updateStatus();
  };
  const updateBoard = (fromX, fromY, toX, toY) => {
    //removes old piece
    const piece = board[fromY][fromX];
    board[fromY][fromX] = pieceTypes.none;

    //checks for promotions
    if ((toY === boardPieces - 1 || toY === 0) && piece < 3) {
      if (bounds(1, 0, toX, toY) && board[toY][toX + 1] === 0) {
        board[toY][toX + 1] = piece + 8;
        board[toY][toX] = pieceTypes.none;
      } else if (bounds(-1, 0, toX, toY) && board[toY][toX - 1] === 0) {
        board[toY][toX - 1] = piece + 8;
        board[toY][toX] = pieceTypes.none;
      }
      turnsSinceEvent = 0;
    } else if ((toY === boardPieces - 1 || toY === 0) && piece > 8) {
      if (bounds(1, 0, toX, toY) && board[toY][toX + 1] === 0) {
        board[toY][toX + 1] = piece - 8;
        board[toY][toX] = pieceTypes.none;
      } else if (bounds(-1, 0, toX, toY) && board[toY][toX - 1] === 0) {
        board[toY][toX - 1] = piece - 8;
        board[toY][toX] = pieceTypes.none;
      }
      turnsSinceEvent = 0;
    } else {
      board[toY][toX] = piece;
    }

    //checks for jumps
    let friendlyJumpOrShatter = false; //Blocks a multijump
    if (Math.abs(toY - fromY) > 1 || Math.abs(toX - fromX) > 1) {
      //If jumping enemy piece
      if (!comparePieces(board[(toY + fromY) / 2][(toX + fromX) / 2], piece)) {
        if (
          board[(toY + fromY) / 2][(toX + fromX) / 2] ===
          (comparePieces(piece, pieceTypes.red)
            ? pieceTypes.blackMarble
            : pieceTypes.redMarble)
        ) {
          friendlyJumpOrShatter = true; //Shatter condition
        }
        board[(toY + fromY) / 2][(toX + fromX) / 2] = pieceTypes.none;
      } else {
        //Friendly Jump
        friendlyJumpOrShatter = true;
      }
      turnsSinceEvent = 0;
    }

    // reset the validMoves
    validList = [];
    return friendlyJumpOrShatter;
  };

  const changeTurn = (t) => {
    return t === 1 ? 2 : 1;
  };

  // let 0=still playing, 1=red wins, 2=black wins, 3=draw
  // make the assumption that it's now 'turn' player to move
  const getGameState = () => {
    var nextTurn = turn === 1 ? 2 : 1;
    let allMovesList = allMoves(turn);
    let shattered = checkShattered(turn);

    if (allMovesList.length === 0 || shattered) return nextTurn;
    if (turnsSinceEvent >= 80) return 3;
    return 0;
  };

  const moveAI = (moves) => {
    let moveArray = computerMove(moves, copy(board), aiColor);
    movePiece(moveArray[1], moveArray[0], moveArray[3], moveArray[2]);
  };

  //check locations of all pieces
  //run valid moves for each piece
  const allMoves = (curTurn) => {
    let allMovesList = [];
    for (let i = 0; i < boardPieces; i++) {
      for (let j = 0; j < boardPieces; j++) {
        if (normalize(board[i][j]) === curTurn) {
          let toMove = validMoves(board[i][j], i, j, board, false);
          toMove.forEach((element) =>
            allMovesList.push([i, j, element[0], element[1]])
          );
        }
      }
    }
    return allMovesList;
  };

  //check if current player shattered the other(broke opponent's Marble piece)
  const checkShattered = (curTurn) => {
    for (let i = 0; i < boardPieces; i++) {
      for (let j = 0; j < boardPieces; j++) {
        if (
          board[i][j] ===
          (curTurn === pieceTypes.red
            ? pieceTypes.redMarble
            : pieceTypes.blackMarble)
        ) {
          return false;
        }
      }
    }
    return true;
  };

  /* AI FUNCTIONS */
};
new p5(sketch);
