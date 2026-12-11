// Dev tool: turns a written-out game (move notation, see src/notation.txt)
// back into the moves the board plays.
//
// The file can be laid out any way: one turn per line, the move list copied
// from the page ("1.  G C1-D1  B G7-H6"), or turns separated by commas. Every
// turn in the text is read in order and anything else (move numbers, "Draw",
// "Red wins") is ignored. Lines starting with // are comments.

import { BOARD_SIZE, newGame, applyMove, legalMoves, gameResult, RESULT } from "./rules.js";
import { describeTurn } from "./moveNotation.js";

// A piece letter, a space, then squares joined by - x ~ ! ^ (each may end in
// # for the Marble), optionally followed by " (lost)"
const TURN = /(?<![\w!])(B!|[BSGM]) ([A-I][1-9]#?(?:[-x~!^][A-I][1-9]#?)+)( \(lost\))?/g;

const square = (name) => [BOARD_SIZE - Number(name[1]), "ABCDEFGHI".indexOf(name[0])];

// Every turn written in the text, in order
export const readTurns = (text) =>
  [...text.replace(/^\s*\/\/.*$/gm, "").matchAll(TURN)].map((m) => m[0]);

// The moves ([fromY, fromX, toY, toX]) that play the written turns from the
// start of a game, one per step: each jump of a capture chain and each fall
// choice is its own move, as when it's played on the board. Checks every
// move is legal and that the turn it makes is written the same way. If a
// turn can't be played, `error` says which, and `moves` stop before it.
export function replayMoves(text) {
  const turns = readTurns(text);
  const moves = [];
  let state = newGame();

  for (const [i, turn] of turns.entries()) {
    const where = `turn ${i + 1} (${turn})`;
    const fail = (why) => ({ moves, turns: i, error: `${where}: ${why}` });
    if (gameResult(state) !== RESULT.playing) return fail("the game is already over");

    const path = turn.split(" ")[1];
    const squares = path.match(/[A-I][1-9]/g).map(square);
    const separators = path.match(/[-x~!^]/g);
    const steps = [];
    const color = state.turn;

    for (const [k, separator] of separators.entries()) {
      const move = [...squares[k], ...squares[k + 1]];
      // A fall or crush is a move of its own only when the player chose the
      // side; otherwise it happened automatically with the landing move
      if ((separator === "!" || separator === "^") && !state.placeFrom) continue;
      if (!legalMoves(state).some((legal) => legal.join() === move.join())) {
        return fail("that move isn't legal here");
      }
      const before = state;
      state = applyMove(state, move);
      steps.push({ before, move, after: state });
    }

    if (state.turn === color) return fail("the turn isn't finished");
    const played = describeTurn(steps);
    if (played !== turn) return fail(`those moves are written ${played}`);
    moves.push(...steps.map(({ move }) => move));
  }
  return { moves, turns: turns.length, error: null };
}
