// The small example boards in the Rules & Strategy Guide (guide.html). Each
// board plays a short script on a loop, using the same rules and notation
// reader as the game.
//
// A board script, one instruction per line (blank lines and // comments are
// ignored):
//
//   Red: B D8, M E1          pieces to start with (B! is a Fallen Basalt)
//   Black: G F9, M E9
//   Start                    or: the standard starting position
//   B D8-E9!F9               turns, in notation; move numbers are ignored and
//   1. B C3-B4  B G7-H6      several turns may share a line
//   pause 2                  wait 2 seconds here instead of 1
//   repeat                   when it's done, start again (the default)
//   stop                     or: stay on the final position
//
// Turns don't have to alternate: each is played by the side whose piece
// moves, so an example only needs the pieces it's about. Each step (a move, a
// jump in a chain, a fall) shows for 1 second, the finished position for 3,
// then the board starts again. `pause` after a turn replaces the wait after
// it (at the end, the 3 seconds); before the first turn, the wait on the
// starting position.

import { BOARD_SIZE, pieceTypes, normalize, comparePieces, newGame, copyBoard } from "./rules.js";
import { TURN, square, playTurn } from "./replay.js";
import { kingCorners, slateCorners, graniteCorners, returnCorners } from "./pieceShapes.js";

export const STEP_PAUSE = 1; // seconds between steps
export const END_PAUSE = 3; // seconds on the finished position before repeating

const PIECES = {
  red: { B: pieceTypes.red, "B!": pieceTypes.redReturn, S: pieceTypes.redSlate, G: pieceTypes.redGranite, M: pieceTypes.redMarble },
  black: { B: pieceTypes.black, "B!": pieceTypes.blackReturn, S: pieceTypes.blackSlate, G: pieceTypes.blackGranite, M: pieceTypes.blackMarble },
};

// Reads a board script into the frames to show: { board, marks, turn, wait }
// (marks: the squares the last step moved from and to; turn: the index of
// the turn being played, or -1 for the starting position; wait: seconds).
// Returns { frames, turns, loop, error }.
export function readBoardScript(text) {
  const empty = () => Array.from({ length: BOARD_SIZE }, () => new Array(BOARD_SIZE).fill(pieceTypes.none));
  let board = empty();
  const turns = [];
  const pauses = new Map(); // turn index (-1: before the first) -> seconds
  let loop = true;

  for (const raw of text.split("\n")) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (!line) continue;
    const setup = line.match(/^(red|black)\s*:\s*(.*)$/i);
    if (setup) {
      const side = PIECES[setup[1].toLowerCase()];
      for (const entry of setup[2].split(",").map((e) => e.trim()).filter(Boolean)) {
        const m = entry.match(/^(B!|[BSGM])\s+([A-I][1-9])$/);
        if (!m) return { error: `can't read the piece "${entry}"` };
        const [y, x] = square(m[2]);
        board[y][x] = side[m[1]];
      }
      continue;
    }
    if (/^start$/i.test(line)) {
      board = copyBoard(newGame().board);
      continue;
    }
    const pause = line.match(/^pause\s+(\d+(?:\.\d+)?)$/i);
    if (pause) {
      pauses.set(turns.length - 1, Number(pause[1]));
      continue;
    }
    if (/^repeat$/i.test(line)) { loop = true; continue; }
    if (/^stop$/i.test(line)) { loop = false; continue; }
    const found = [...line.matchAll(TURN)].map((m) => m[0].replace(" (lost)", "!!"));
    if (found.length === 0) return { error: `can't read "${line}"` };
    turns.push(...found);
  }

  const frames = [{ board, marks: [], turn: -1, wait: pauses.get(-1) ?? STEP_PAUSE }];
  let state = { ...newGame(), board };
  for (const [i, turn] of turns.entries()) {
    // Each turn is played by the side whose piece it moves
    const [fromY, fromX] = square(turn.match(/[A-I][1-9]/)[0]);
    const piece = state.board[fromY][fromX];
    if (piece === pieceTypes.none) return { error: `turn ${i + 1} (${turn}): there's no piece on ${turn.match(/[A-I][1-9]/)[0]}` };
    const played = playTurn({ ...state, turn: normalize(piece) }, turn);
    if (played.error) return { error: `turn ${i + 1} (${turn}): ${played.error}` };
    for (const { before, move, after } of played.steps) {
      const [y1, x1, y2, x2] = move;
      if (y1 === y2 && x1 === x2) continue; // the Slate staying after a Stenskred
      const marks = [[y1, x1], [y2, x2]];
      // A piece that falls or rises on its own is shown on the square it
      // reached first, then where it ends up
      if (!before.placeFrom) {
        const reached = movedOnly(before.board, move);
        if (!sameBoard(reached, after.board)) frames.push({ board: reached, marks, turn: i, wait: STEP_PAUSE });
      }
      frames.push({ board: after.board, marks, turn: i, wait: STEP_PAUSE });
    }
    frames[frames.length - 1].wait = pauses.get(i) ?? (i === turns.length - 1 ? END_PAUSE : STEP_PAUSE);
    state = played.state;
  }
  return { frames, turns, loop, error: null };
}

// The board with the piece moved from one square to the other (and any enemy
// piece it jumped removed), before it falls or rises
function movedOnly(board, [y1, x1, y2, x2]) {
  const next = copyBoard(board);
  const piece = next[y1][x1];
  next[y1][x1] = pieceTypes.none;
  next[y2][x2] = piece;
  if (Math.abs(y2 - y1) === 2 || Math.abs(x2 - x1) === 2) {
    const [oy, ox] = [(y1 + y2) / 2, (x1 + x2) / 2];
    if (!comparePieces(next[oy][ox], piece)) next[oy][ox] = pieceTypes.none;
  }
  return next;
}

const sameBoard = (a, b) => a.every((row, y) => row.every((p, x) => p === b[y][x]));

/* DRAWING */

const SHAPES = [
  [[pieceTypes.redMarble, pieceTypes.blackMarble], kingCorners],
  [[pieceTypes.redSlate, pieceTypes.blackSlate], slateCorners],
  [[pieceTypes.redGranite, pieceTypes.blackGranite], graniteCorners],
  [[pieceTypes.redReturn, pieceTypes.blackReturn], returnCorners],
];

// Draws `frame` onto a 2D canvas context, `size` pixels square, in the
// game's colours
function drawFrame(ctx, size, { board, marks }) {
  const sq = size / BOARD_SIZE;
  ctx.clearRect(0, 0, size, size);
  ctx.font = `${Math.round(sq * 0.36)}px Bodoni, serif`;
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const dark = (x + y) % 2 === 0;
      ctx.fillStyle = dark ? "#808080" : "#ffffff";
      ctx.fillRect(x * sq, y * sq, sq, sq);
      if (marks.some(([my, mx]) => my === y && mx === x)) {
        ctx.fillStyle = "rgba(255, 200, 0, 0.45)";
        ctx.fillRect(x * sq, y * sq, sq, sq);
      }
      // Coordinates, as on the game's board
      ctx.fillStyle = dark ? "#ffffff" : "#808080";
      if (x === 0) ctx.fillText(String(BOARD_SIZE - y), 2, y * sq + sq * 0.36);
      if (y === BOARD_SIZE - 1) ctx.fillText("ABCDEFGHI"[x], x * sq + sq * 0.62, size - 3);

      const piece = board[y][x];
      if (piece === pieceTypes.none) continue;
      const cx = x * sq + sq / 2;
      const cy = y * sq + sq / 2;
      const d = sq * 0.75;
      ctx.fillStyle = normalize(piece) === pieceTypes.red ? "rgb(255, 32, 32)" : "#000000";
      ctx.beginPath();
      ctx.arc(cx, cy, d / 2, 0, Math.PI * 2);
      ctx.fill();
      const corners = SHAPES.find(([kinds]) => kinds.includes(piece))?.[1];
      if (corners) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        corners.forEach(([cxr, cyr], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, cx + cxr * d, cy + cyr * d));
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  ctx.strokeStyle = "#999";
  ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
}

// Replaces `element` (whose text is a board script) with an animated board
// and the turns it plays, the current one highlighted. Clicking the board
// starts it again.
export function mountMiniBoard(element, size = 216) {
  const script = readBoardScript(element.textContent);
  const box = document.createElement("div");
  box.className = "mini-board";
  element.replaceWith(box);
  if (script.error) {
    box.textContent = `Board error: ${script.error}`;
    box.classList.add("error");
    console.error("Rules & Strategy Guide board:", script.error, element.textContent);
    return;
  }

  const canvas = document.createElement("canvas");
  const ratio = window.devicePixelRatio || 1;
  canvas.width = canvas.height = Math.round(size * ratio);
  canvas.style.width = canvas.style.height = `${size}px`;
  canvas.title = "Click to start again";
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);

  const list = document.createElement("div");
  list.className = "mini-board-turns";
  const turnLines = script.turns.map((turn) => {
    const line = document.createElement("div");
    line.textContent = turn;
    list.append(line);
    return line;
  });
  box.append(canvas, list);

  let index = 0;
  let timer = null;
  const show = () => {
    const frame = script.frames[index];
    drawFrame(ctx, size, frame);
    turnLines.forEach((line, i) => line.classList.toggle("current", i === frame.turn));
    const last = index === script.frames.length - 1;
    if (last && !script.loop) return;
    timer = setTimeout(() => {
      index = last ? 0 : index + 1;
      show();
    }, frame.wait * 1000);
  };
  canvas.addEventListener("click", () => {
    clearTimeout(timer);
    index = 0;
    show();
  });
  show();
}
