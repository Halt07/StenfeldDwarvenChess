import p5 from "p5";
import { computerMove } from "./ai.js";
import {
  BOARD_SIZE,
  RESULT,
  pieceTypes,
  normalize,
  comparePieces,
  newGame,
  applyMove,
  gameResult,
  targetsFrom,
} from "./rules.js";

/* GLOBAL VARIABLES */

let squareSize = 80; // 60
let pieceSize = 60; // 45
const boardPieces = BOARD_SIZE;
let boardSize = boardPieces * squareSize;

// var aiColor = pieceTypes.black; // set AI to black pieces
let aiColor = pieceTypes.none; // disable AI

let state; // game state from rules.js: board, turn, capture chain, draw count
let selected; // [x, y] of the selected piece
let validList; // [y, x] squares the selected piece can move to
let button;
let button2;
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

const contains = (a, obj) => {
  return JSON.stringify(a).includes(JSON.stringify(obj));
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
    state = newGame();
    selected = null;
    validList = [];

    p.createCanvas(boardSize + squareSize * 3.5, boardSize);
    p.stroke("black");
    p.square(1, 1, boardSize - 2);
    p.noStroke();
    if (state.turn === aiColor) moveAI();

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
    const piece = state.board[y][x];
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
    const result = gameResult(state);
    if (result !== RESULT.playing) {
      if (result === RESULT.redWins) status = "Red Wins!";
      else if (result === RESULT.blackWins) status = "Black Wins";
      else if (result === RESULT.draw) status = "Draw Game";
    } else if (state.turn === pieceTypes.red) status = "Red to move.";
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
      squareSize = (2 * minDim) / 3 / boardPieces;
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
    if (gameResult(state) !== RESULT.playing) return;
    if (y < 0 || y >= boardPieces || x < 0 || x >= boardPieces) return;
    // In a capture chain the jumping piece stays selected
    const inChain = state.chainFrom !== null;

    if (state.board[y][x] === pieceTypes.none) {
      //square selected is empty
      if (!selected) return;

      // check if selected position is located in validList
      if (contains(validList, [y, x])) {
        const [selectedX, selectedY] = selected;
        makeMove([selectedY, selectedX, y, x]);
      } else if (!inChain) {
        //deselect selection
        selected = null;
        validList = [];
      }
    } else {
      if (normalize(state.board[y][x]) === state.turn && !inChain) {
        selected = [x, y];
        validList = targetsFrom(state, y, x);
      } else if (!inChain) {
        selected = null;
        validList = [];
      }
    }

    updateStatus();
    p.redraw();
  };

  // Plays a move ([fromY, fromX, toY, toX]) and hands over to the AI if
  // it's the AI's turn next
  const makeMove = (move) => {
    state = applyMove(state, move);

    if (state.chainFrom) {
      // Capture chain: the same piece must jump again
      const [y, x] = state.chainFrom;
      selected = [x, y];
      validList = targetsFrom(state, y, x);
      if (state.turn === aiColor) moveAI();
      p.redraw();
      return;
    }

    selected = null;
    validList = [];
    if (gameResult(state) === RESULT.playing && state.turn === aiColor) {
      setTimeout(moveAI, 1);
    }
    p.redraw();
    updateStatus();
  };

  /* AI FUNCTIONS */

  const moveAI = () => makeMove(computerMove(state, aiColor));
};
new p5(sketch);
