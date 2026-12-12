// Move notation for Stenfeld (the format is described in src/notation).
//
//   Squares:  column A-I (left to right), row 1-9 (bottom to top), e.g. E3
//   Pieces:   B Basalt, B! Fallen Basalt, S Slate, G Granite, M Marble
//   Moves:    G A3-A4      move
//             G A3xC5      break (capture); chains continue: G A3xC5xC3
//             G A3xC5#     shatter (breaking the Marble)
//             S C3~E5      Stenskred (jumping a friendly piece)
//             S C3~E5xG7   Stenskred, then a capture from where it lands
//             B D8-E9!F9   fall / return: moves to E9, then falls to F9
//             B D8-E9^F9   crush: moves to E9, then falls onto the enemy
//                          piece on F9 (B D8-E9^F9# if it's the Marble)
//             B C7xE9!F9   a capture that ends in a fall (or ^ for a crush)
//             B C7xE9!F9xD7  a fall on a capture keeps jumping if it can
//             B D8-E9!!       a Basalt that falls with nowhere to go (lost)

import { BOARD_SIZE, pieceTypes, comparePieces } from "./rules.js";

export const squareName = (y, x) => "ABCDEFGHI"[x] + (BOARD_SIZE - y);

const LETTERS = {
  [pieceTypes.red]: "B",
  [pieceTypes.black]: "B",
  [pieceTypes.redReturn]: "B!",
  [pieceTypes.blackReturn]: "B!",
  [pieceTypes.redSlate]: "S",
  [pieceTypes.blackSlate]: "S",
  [pieceTypes.redGranite]: "G",
  [pieceTypes.blackGranite]: "G",
  [pieceTypes.redMarble]: "M",
  [pieceTypes.blackMarble]: "M",
};

const isMarble = (piece) =>
  piece === pieceTypes.redMarble || piece === pieceTypes.blackMarble;

// Basalt and Fallen Basalt fall/return on reaching an end row
const fallsOrReturns = (piece, toY) =>
  (toY === 0 || toY === BOARD_SIZE - 1) &&
  (piece === pieceTypes.red ||
    piece === pieceTypes.black ||
    piece === pieceTypes.redReturn ||
    piece === pieceTypes.blackReturn);

// The step aside after a fall/return onto (y, x), judged by what was there
// before: an empty square is a fall ("!F9"), an enemy piece a crush ("^F9")
const stepAside = (boardBefore, y, x) => {
  const target = boardBefore[y][x];
  if (target === pieceTypes.none) return `!${squareName(y, x)}`;
  return `^${squareName(y, x)}${isMarble(target) ? "#" : ""}`;
};

// Notation for one player's whole turn. `steps` are the moves the player made
// that turn, in order, each as { before, move, after }: the state before the
// move, the move ([fromY, fromX, toY, toX]) and the state after it. A turn is
// one move, plus any capture-chain jumps and fall/return choices that follow.
export function describeTurn(steps) {
  const [fromY, fromX] = steps[0].move;
  const piece = steps[0].before.board[fromY][fromX];
  let text = `${LETTERS[piece]} ${squareName(fromY, fromX)}`;

  for (const { before, move, after } of steps) {
    const [y1, x1, y2, x2] = move;
    if (y1 === y2 && x1 === x2) continue; // staying put after a Stenskred

    // Choosing where a falling/returning piece goes (or which piece it crushes)
    if (before.placeFrom) {
      text += stepAside(before.board, y2, x2);
      continue;
    }

    const moving = before.board[y1][x1];
    const jump = Math.abs(y2 - y1) > 1 || Math.abs(x2 - x1) > 1;
    let separator = "-";
    let shatter = false;
    if (jump) {
      const over = before.board[(y1 + y2) / 2][(x1 + x2) / 2];
      if (comparePieces(over, moving)) {
        separator = "~";
      } else {
        separator = "x";
        shatter = isMarble(over);
      }
    }
    text += separator + squareName(y2, x2) + (shatter ? "#" : "");

    // Falling or returning: the step aside follows the landing square
    // (B D8-E9!F9). If the player chooses it, it's the next step.
    if (!fallsOrReturns(moving, y2) || after.placeFrom) continue;

    // Placed automatically: find the side square that changed
    const side = [x2 + 1, x2 - 1].find(
      (x) =>
        x >= 0 && x < BOARD_SIZE && before.board[y2][x] !== after.board[y2][x]
    );
    text +=
      side === undefined ? "!!" : stepAside(before.board, y2, side);
  }
  return text;
}
