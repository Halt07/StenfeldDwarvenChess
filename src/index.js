import p5 from "p5";
import {
  computerMove,
  DIFFICULTIES,
  DEFAULT_DIFFICULTY,
  STYLES,
  DEFAULT_STYLE,
  PIECE_KINDS,
  DEFAULT_PREFERENCES,
  suggestMove,
} from "./ai.js";
import {
  BOARD_SIZE,
  RESULT,
  pieceTypes,
  normalize,
  comparePieces,
  newGame,
  MODES,
  applyMove,
  gameResult,
  drawReason,
  endedOnPieces,
  pieceCounts,
  shufflerOf,
  targetsFrom,
  DRAW_AFTER,
  SHUFFLE_LIMIT,
} from "./rules.js";
import { describeTurn } from "./moveNotation.js";
import { kingCorners, slateCorners, graniteCorners, returnCorners } from "./pieceShapes.js";
import { replayMoves, replayMode, square, rowName } from "./replay.js";
import { createGameSounds } from "./sounds/index.js";
import { survivalScore } from "./score.js";

/* GLOBAL VARIABLES */

let squareSize = 80; // 60
let pieceSize = 60; // 45
const boardPieces = BOARD_SIZE;
let boardSize = boardPieces * squareSize;
let historyPanelSize = 4.5;

// Who the AI plays in each Players setting
const PLAYER_MODES = {
  twoPlayer: { label: "2 Players", ai: [] },
  onePlayer: { label: "1 Player", ai: [pieceTypes.black] },
  aiVsAi: { label: "AI vs AI", ai: [pieceTypes.red, pieceTypes.black] },
};
// Pause before each AI move (and each jump of a capture chain), in ms
const AI_DELAYS = {
  0: "No delay",
  250: "0.25s delay",
  500: "0.5s delay",
  1000: "1s delay",
  2000: "2s delay",
};
let playerMode = "twoPlayer";
let aiDelay = 1000;
let aiTimer = null; // pending AI move (or replay move), cancelled on reset

// Dev tool: replays a written-out game from a file in this project, one move
// per AI delay. Start the dev server with the file's path (from the project
// folder) to use it, e.g.  VITE_REPLAY_FILE=replays/example.txt pnpm start
// When the file runs out (or reaches a turn it can't play), the game carries
// on from there under the Players setting: AI or people. Reset restarts the
// replay. Left out of production builds.
const REPLAY_FILE = import.meta.env.DEV
  ? import.meta.env.VITE_REPLAY_FILE?.trim().replace(/^\.?\//, "") || null
  : null;
// The game mode (see MODES in rules.js), from the address: Standard at the
// top (/StenfeldDwarvenChess/), the others under it, e.g.
// /StenfeldDwarvenChess/Endless. Anything else plays Standard.
const BASE = import.meta.env.BASE_URL; // "/StenfeldDwarvenChess/", or "/" in dev
const MODE = (() => {
  const path = window.location.pathname;
  const name = path.startsWith(BASE) ? path.slice(BASE.length).split("/")[0].toLowerCase() : "";
  return Object.hasOwn(MODES, name) ? name : "standard";
})();
// The guide, at the top whichever mode's address the game is at
const GUIDE_URL = `${BASE}guide.html`;

// Plays a written game from this mode's start. A game that names another
// mode ("// Mode: Survival") isn't played: it says where to open it. One
// naming no mode plays in this one.
const replayInMode = (text) => {
  const named = replayMode(text) ?? MODE;
  if (named === MODE) return replayMoves(text, MODE);
  const { name } = MODES[named];
  const where = named === "standard" ? BASE : `${BASE}${name}`;
  return { moves: [], turns: 0, error: `it's a ${name} game: open it at ${where}` };
};

// The game being replayed: the dev file once it's read, or a game pasted
// into the move list (see editMoveList). { moves, turns, error } from
// replayMoves, plus its name for the status line and the text it came from.
// Null when there's none.
let replay = null;
let replayStep = 0; // index of the next move in replay.moves
// Whether the move list is open as text to edit (see editMoveList)
let editing = false;
// Each AI player's difficulty, style, piece values and likes (see
// DEFAULT_PREFERENCES in ai.js), edited in the "AI preferences" table and
// kept between visits
const PREFERENCES_KEY = "stenfeld-ai-preferences";
const defaultPreferences = () => ({
  difficulty: DEFAULT_DIFFICULTY,
  style: DEFAULT_STYLE,
  ...structuredClone(DEFAULT_PREFERENCES),
});
const preferences = loadPreferences();

function loadPreferences() {
  const prefs = {
    [pieceTypes.red]: defaultPreferences(),
    [pieceTypes.black]: defaultPreferences(),
  };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY));
    for (const color of [pieceTypes.red, pieceTypes.black]) {
      const { difficulty, style } = saved?.[color] ?? {};
      if (Object.hasOwn(DIFFICULTIES, difficulty)) {
        prefs[color].difficulty = difficulty;
      }
      if (Object.hasOwn(STYLES, style)) prefs[color].style = style;
      for (const field of ["value", "likes"]) {
        for (const kind of Object.keys(PIECE_KINDS)) {
          const n = saved?.[color]?.[field]?.[kind];
          if (Number.isFinite(n)) prefs[color][field][kind] = n;
        }
      }
    }
  } catch {
    // nothing saved, or it can't be read: keep the defaults
  }
  return prefs;
}

const savePreferences = () => {
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // storage unavailable: the preferences still apply until the page closes
  }
};

// The preferences table, with a column pair for the Red AI and the Black
// AI: a difficulty and a style dropdown, then a Value and a Likes number
// input for each piece kind. Cells are coloured by side (red / black class).
function buildPreferencesTable() {
  const table = document.getElementById("preferences-table");
  const sides = [
    [pieceTypes.red, "Red AI", "red"],
    [pieceTypes.black, "Black AI", "black"],
  ];
  const sideCell = (row, sideClass, span = 1) => {
    const cell = row.insertCell();
    cell.className = sideClass;
    cell.colSpan = span;
    return cell;
  };

  const head = table.createTHead();
  const top = head.insertRow();
  top.insertCell();
  for (const [, label, sideClass] of sides) {
    sideCell(top, sideClass, 2).textContent = label;
  }

  // Difficulty and style
  const body = table.createTBody();
  const dropdowns = [
    ["difficulty", "Difficulty", DIFFICULTIES],
    ["style", "Style", STYLES],
  ];
  for (const [field, name, choices] of dropdowns) {
    const row = body.insertRow();
    row.insertCell().textContent = name;
    for (const [color, , sideClass] of sides) {
      const select = document.createElement("select");
      for (const [key, { label }] of Object.entries(choices)) {
        select.add(new Option(label, key));
      }
      select.dataset.color = color;
      select.dataset.field = field;
      select.value = preferences[color][field];
      select.addEventListener("change", () => {
        preferences[color][field] = select.value;
        savePreferences();
      });
      sideCell(row, sideClass, 2).append(select);
    }
  }

  const sub = body.insertRow();
  sub.className = "subhead";
  sub.insertCell().textContent = "Piece";
  for (const [, , sideClass] of sides) {
    sideCell(sub, sideClass).textContent = "Value";
    sideCell(sub, sideClass).textContent = "Likes";
  }

  for (const [kind, name] of Object.entries(PIECE_KINDS)) {
    const row = body.insertRow();
    row.insertCell().textContent = name;
    for (const [color, , sideClass] of sides) {
      for (const field of ["value", "likes"]) {
        const input = document.createElement("input");
        input.type = "number";
        input.step = field === "value" ? "1" : "0.5";
        if (field === "value") input.min = "0";
        input.dataset.color = color;
        input.dataset.field = field;
        input.dataset.kind = kind;
        input.value = preferences[color][field][kind];
        input.addEventListener("change", () => {
          const n = Number(input.value);
          if (input.value === "" || !Number.isFinite(n)) {
            input.value = preferences[color][field][kind]; // undo bad input
            return;
          }
          preferences[color][field][kind] = n;
          savePreferences();
        });
        sideCell(row, sideClass).append(input);
      }
    }
  }

  document.getElementById("preferences-defaults").addEventListener("click", () => {
    for (const color of [pieceTypes.red, pieceTypes.black]) {
      preferences[color] = defaultPreferences();
    }
    for (const control of table.querySelectorAll("input, select")) {
      const { color, field, kind } = control.dataset;
      const value = preferences[color][field];
      control.value = kind ? value[kind] : value;
    }
    savePreferences();
  });
  updatePreferencesEnabled();
}

// Greys out and disables the columns of a side the AI isn't playing (Red in
// 1 Player mode, both sides with 2 Players)
function updatePreferencesEnabled() {
  const aiColors = PLAYER_MODES[playerMode].ai;
  const table = document.getElementById("preferences-table");
  for (const [sideClass, color] of [
    ["red", pieceTypes.red],
    ["black", pieceTypes.black],
  ]) {
    const off = !aiColors.includes(color);
    for (const cell of table.querySelectorAll(`td.${sideClass}`)) {
      cell.classList.toggle("off", off);
      for (const control of cell.querySelectorAll("input, select")) {
        control.disabled = off;
      }
    }
  }
}

// Sound effects (src/sounds), on or off, kept between visits
const SOUND_KEY = "stenfeld-sound";
const sounds = createGameSounds();
let soundOn = true;
try {
  soundOn = localStorage.getItem(SOUND_KEY) !== "off";
} catch {
  // storage unavailable: sound stays on
}
const playSound = (event, delay = 0) => {
  if (soundOn) sounds.play(event, delay);
};

// The sounds for one move ([fromY, fromX, toY, toX]) from `before` to
// `after`, in order: a step, a break (each jump over an enemy piece, or a
// falling Basalt crushing one), a Stenskred, a fall or return; then the
// game's end: a shatter in place of the winning break, or the gong for a
// draw or a win on pieces. When a falling Basalt has two sides to choose
// from, its fall sounds when the side is chosen, not when it reaches the row.
const BASALTS = [pieceTypes.red, pieceTypes.black, pieceTypes.redReturn, pieceTypes.blackReturn];
const moveSounds = (before, [fromY, fromX, toY, toX], after) => {
  if (fromY === toY && fromX === toX) return []; // a Slate staying put after its Stenskred
  const events = [];
  const piece = before.board[fromY][fromX];
  if (before.placeFrom) {
    // a falling/returning Basalt's chosen side: the fall, and a crush when it
    // lands on an enemy piece
    events.push("fall");
    if (before.board[toY][toX] !== pieceTypes.none) events.push("break");
  } else {
    if (Math.abs(toY - fromY) > 1 || Math.abs(toX - fromX) > 1) {
      const over = before.board[(fromY + toY) / 2][(fromX + toX) / 2];
      events.push(comparePieces(over, piece) ? "stenskred" : "break");
    } else {
      events.push("move");
    }
    // Reaching an end row falls or returns now, unless there are two sides
    // to choose from (then it waits for the choice, above)
    if (BASALTS.includes(piece) && (toY === 0 || toY === boardPieces - 1) && !after.placeFrom) {
      events.push("fall");
    }
  }
  const result = gameResult(after);
  if (result === RESULT.draw || (result !== RESULT.playing && endedOnPieces(after))) {
    events.push("called");
  } else if (result !== RESULT.playing) {
    const i = events.lastIndexOf("break");
    if (i === -1) events.push("shatter");
    else events[i] = "shatter";
  }
  return events;
};

let state; // game state from rules.js: board, turn, capture chain, draw count
let history = []; // notation of each finished turn, Red's first
let turnSteps = []; // { before, move, after } for the turn in progress
let positions = []; // state after each finished turn: positions[0] is the start
// Stepping through the game: the number of turns whose position is shown
// (0: the start), or null to show the game as it stands. Only for looking:
// the game carries on underneath, and board clicks wait until it's back.
let viewing = null;
// The state on the board: the one being looked at, or the game's
const shownState = () => (viewing === null ? state : positions[viewing]);
let selected; // [x, y] of the selected piece
let validList; // [y, x] squares the selected piece can move to
let button;
let hintButton;
// The hint button's suggestion: { squares: Set of "y,x" keys, text }: the
// whole suggested turn, shown until a move is made, or null
let hint = null;
let playersSelect;
let delaySelect;
let sidePanel = null; // off-screen buffer: piece key and instructions
let narrowLayout = false; // phones upright: the piece key under the board (resizeLayout)
let guideLink = null; // the side panel's guide link: { top, bottom } in pixels
let curWindowWidth, curWindowHeight;

// Text sizes were designed for 80px squares; scale them with the board
const scaledText = (size) => (size * squareSize) / 80;

// Whether the selected piece can move to (y, x)
const isTarget = (y, x) => validList.some(([ty, tx]) => ty === y && tx === x);

// Squares of the last move, highlighted on the board: every square the turn
// in progress has passed through so far, else the last finished turn's. Read
// from the move notation, which names each one (B C7xE9!D9xF7: C7, E9, D9,
// F7), so falls and crushes are included.
let moved = new Set(); // "y,x" keys, set by updateMoved before each redraw
const updateMoved = () => {
  let turn;
  if (viewing !== null) turn = history[viewing - 1]; // the move that led there
  else turn = turnSteps.length ? describeTurn(turnSteps) : history[history.length - 1];
  moved = notationSquares(turn);
};
const wasMoved = (y, x) => moved.has(`${y},${x}`);
// Squares named in a turn's notation (B C7xE9!D9xF7: C7, E9, D9, F7), as
// "y,x" keys
const notationSquares = (turn) =>
  new Set((turn?.match(/[A-I][1-9]/g) ?? []).map((name) => square(name).join()));
// Whether (y, x) is on the hint's path
const isHint = (y, x) => hint !== null && hint.squares.has(`${y},${x}`);

// Board colours: plain squares, and the last move's squares (a yellow tint)
const SQUARE_COLORS = {
  dark: [0x80, 0x80, 0x80],
  light: [0xff, 0xff, 0xff],
  movedDark: [0xa8, 0xa0, 0x3c],
  movedLight: [0xf2, 0xee, 0x96],
  hintDark: [0x4f, 0x7c, 0xc4],
  hintLight: [0xa9, 0xcb, 0xf5],
};

//SKETCH FUNCTION
let sketch = function (p) {
  /* RESET AND DRAWING FUNCTIONS */

  p.setup = () => {
    p.createCanvas(1, 1).parent("app"); // sized in resizeLayout()

    // Controls under the board: players, difficulty, style / delay, reset
    playersSelect = p.createSelect().parent("controls");
    for (const [key, { label }] of Object.entries(PLAYER_MODES)) {
      playersSelect.option(label, key);
    }
    playersSelect.selected(playerMode);
    playersSelect.changed(() => setPlayerMode(playersSelect.value()));
    playersSelect.attribute("title", "Players (A: AI vs AI)");

    delaySelect = p.createSelect().parent("controls");
    for (const [ms, label] of Object.entries(AI_DELAYS)) {
      delaySelect.option(label, ms);
    }
    delaySelect.selected(String(aiDelay));
    delaySelect.changed(() => {
      aiDelay = Number(delaySelect.value());
    });
    delaySelect.attribute("title", "Pause before each AI move");

    button = p.createButton("Reset").parent("controls");
    button.mousePressed(reset);
    button.attribute("title", "Reset (R)");

    hintButton = p.createButton("Hint").parent("controls");
    hintButton.mousePressed(showHint);
    hintButton.attribute("title", "Suggest a move (H)");

    buildPreferencesTable();

    if (REPLAY_FILE) {
      playersSelect.attribute("title", "Players once the replay runs out (A: AI vs AI)");
      loadReplay();
    }

    for (const control of allControls()) {
      control.style("font-family", "Bodoni");
    }

    document.addEventListener("keydown", shortcut);
    // Browsers allow sound only after the player clicks or presses a key
    for (const type of ["pointerdown", "keydown"]) {
      document.addEventListener(type, sounds.unlock, true);
    }
    document.getElementById("sound-toggle").addEventListener("click", toggleSound);
    // The mode in the title (Standard isn't named), and the guide link
    // pointing at the top
    if (MODE !== "standard") {
      const title = `Stenfeld - Dwarven Chess: ${MODES[MODE].name}`;
      document.querySelector("h1").textContent = title;
      document.title = title;
    }
    document.getElementById("guide-link").href = GUIDE_URL;
    // The guide link in the piece key, when the key is under the board
    const key = document.getElementById("key");
    const overKeyLink = (event) =>
      guideLink !== null && event.offsetY >= guideLink.top && event.offsetY <= guideLink.bottom;
    key.addEventListener("click", (event) => {
      if (overKeyLink(event)) window.open(GUIDE_URL, "_blank");
    });
    key.addEventListener("mousemove", (event) => {
      key.style.cursor = overKeyLink(event) ? "pointer" : "default";
    });
    showSoundSetting();
    // The button under the move list: edit it as text, then run it
    document.getElementById("history-button").addEventListener("click", () =>
      editing ? runMoveList() : editMoveList()
    );
    // Clicking a move in the move list shows the board after it
    document.getElementById("history-list").addEventListener("click", (event) => {
      const cell = event.target.closest("td[data-turn]");
      if (cell) viewTurn(Number(cell.dataset.turn));
    });

    p.noLoop(); // only redraw when something changes
    resizeLayout();
    reset();
  };

  // Switches the Players setting and starts a new game (when replaying a
  // file, keeps the game: the setting applies once the file runs out)
  const setPlayerMode = (mode) => {
    playerMode = mode;
    playersSelect.selected(mode);
    updatePreferencesEnabled();
    if (!REPLAY_FILE && !replay) return reset();
    scheduleAI();
    updateStatus();
  };

  // Keyboard shortcuts: ← and → step through the game's positions, Home
  // shows the start, End or Esc returns to the game (see viewTurn).
  // P opens or closes the AI preferences, A switches to
  // AI vs AI, R resets, H shows a hint, S turns sound on or off, G opens the Rules & Strategy Guide in
  // a new tab. Ignored while typing in a field or with a modifier
  // key held (so Cmd+R still reloads the page).
  const shortcut = (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target.closest?.("input, select, textarea")) return;
    const key = event.key.toLowerCase();
    // Holding an arrow keeps stepping; other keys act once
    if (event.repeat && key !== "arrowleft" && key !== "arrowright") return;
    if (key === "arrowleft") {
      if (history.length === 0) return;
      viewTurn(Math.max(0, (viewing ?? history.length) - 1));
    } else if (key === "arrowright") {
      if (viewing === null) return;
      viewTurn(viewing + 1);
    } else if (key === "home") {
      if (history.length === 0) return;
      viewTurn(0);
    } else if (key === "end" || key === "escape") {
      if (viewing === null) return;
      viewTurn(null);
    } else if (key === "p") {
      const panel = document.getElementById("preferences");
      panel.open = !panel.open;
    } else if (key === "a") {
      if (playerMode !== "aiVsAi") setPlayerMode("aiVsAi");
    } else if (key === "r") {
      reset();
    } else if (key === "h") {
      showHint();
    } else if (key === "s") {
      toggleSound();
    } else if (key === "g") {
      window.open(GUIDE_URL, "_blank");
    } else {
      return;
    }
    event.preventDefault();
  };

  // Reads the replay file through the dev server and starts the game over
  const loadReplay = async () => {
    try {
      const response = await fetch(`/${encodeURI(REPLAY_FILE)}`);
      // A missing file comes back as the page itself
      const type = response.headers.get("content-type") ?? "";
      if (!response.ok || type.includes("text/html")) {
        throw new Error("file not found in the project");
      }
      const text = await response.text();
      replay = { ...replayInMode(text), name: REPLAY_FILE, text };
      if (replay.turns === 0 && !replay.error) {
        replay.error = "no moves found in the file";
      }
    } catch (e) {
      replay = { moves: [], turns: 0, error: e.message, name: REPLAY_FILE, text: "" };
    }
    startGame();
  };

  const allControls = () => [
    playersSelect,
    delaySelect,
    button,
    hintButton,
  ];

  // Sizes the board, canvas and controls to fit the window
  const resizeLayout = () => {
    curWindowWidth = window.innerWidth;
    curWindowHeight = window.innerHeight;
    const minDim = Math.min(curWindowWidth, curWindowHeight);
    // Wide: board (9 squares) + piece key (3.5) + move list must fit the width.
    // Narrow: the move list goes under the controls, so only the board and
    // key must fit; used when that makes the board bigger (phones upright).
    const wideSquare = Math.min(
      (2 * minDim) / 3 / boardPieces,
      (curWindowWidth - 40) / (boardPieces + 3.5 + historyPanelSize)
    );
    // (narrow: the board alone across the width; the key goes under it)
    const narrowSquare = Math.min(
      (2 * curWindowHeight) / 3 / boardPieces,
      (curWindowWidth - 24) / boardPieces
    );
    // Narrow only when it makes the board clearly bigger, so a desktop
    // window a little narrower than usual keeps the wide layout
    const narrow = narrowSquare > wideSquare * 1.3;
    narrowLayout = narrow;
    document.body.classList.toggle("narrow", narrow);
    document.body.classList.toggle("wide", !narrow);
    squareSize = narrow ? narrowSquare : wideSquare;
    pieceSize = (squareSize * 3) / 4;
    boardSize = boardPieces * squareSize;
    const canvasWidth = narrow ? boardSize : boardSize + squareSize * 3.5;
    p.resizeCanvas(canvasWidth, boardSize);
    // Text outside the board: as the board scales, but readable on a phone
    const panelText = (size) => (narrow ? Math.max(scaledText(size), size * 0.9) : scaledText(size));

    if (sidePanel) sidePanel.remove(); // rebuilt at the new size on next draw
    sidePanel = null;
    // Narrow: the piece key is built now, at a scale of its own (keyUnit
    // for a square) so its text can be read, and shown under the controls,
    // left of the move list and cut off just below the guide link
    let keyWidth = 0;
    let keyHeight = 0;
    if (narrow) {
      const keyUnit = Math.min(64, (canvasWidth * 0.55) / 3.5);
      sidePanel = atScale(keyUnit, buildSidePanel);
      keyWidth = keyUnit * 3.5;
      keyHeight = guideLink.bottom + keyUnit * 0.2;
      const key = document.getElementById("key");
      sidePanel.elt.style.display = "block"; // p5 hides off-screen buffers
      key.replaceChildren(sidePanel.elt);
      key.style.width = `${keyWidth}px`;
      key.style.height = `${keyHeight}px`;
      key.style.marginTop = `${squareSize / 4}px`; // level with the move list
    }
    const layout = document.getElementById("layout");
    layout.style.gridTemplateColumns = narrow
      ? `${keyWidth}px ${canvasWidth - keyWidth}px`
      : `${boardSize}px ${squareSize * 3.5}px ${squareSize * historyPanelSize}px`;

    // Move list: beside the piece key and as tall as the board; or, narrow,
    // under the controls and as wide as the board and key. It scrolls.
    const historyPanel = document.getElementById("history");
    historyPanel.style.width = narrow ? `${canvasWidth - keyWidth}px` : `${squareSize * historyPanelSize}px`;
    historyPanel.style.height = narrow ? `${keyHeight}px` : `${boardSize}px`;
    historyPanel.style.paddingLeft = `${squareSize * 0.15}px`;
    historyPanel.style.marginTop = narrow ? `${squareSize / 4}px` : "0";
    document.getElementById("history-title").style.fontSize = `${panelText(20)}px`;
    document.getElementById("history-list").style.fontSize = `${panelText(15)}px`;
    document.getElementById("history-edit").style.fontSize = `${panelText(15)}px`;
    document.getElementById("history-button").style.fontSize = `${panelText(15)}px`;

    // Controls centred under the 9-square board, on one row: the dropdowns
    // 2.5 squares wide, the Reset and Hint buttons 1.7 (8.85 squares with
    // gaps). Narrow: two to a row, the dropdowns above the buttons, tall
    // enough to tap.
    const gap = squareSize * 0.15;
    const controls = document.getElementById("controls");
    controls.style.width = `${boardSize}px`;
    controls.style.gap = `${gap}px`;
    controls.style.marginTop = `${squareSize / 4}px`;
    // Piece preferences: right of the controls, under the piece key and move
    // list and as wide as both; or, narrow, under the move list
    const prefsPanel = document.getElementById("preferences");
    prefsPanel.style.width = narrow ? `${canvasWidth}px` : `${squareSize * (3.5 + historyPanelSize)}px`;
    prefsPanel.style.marginTop = `${squareSize / 4}px`;
    prefsPanel.style.fontSize = `${panelText(16)}px`;

    const tapHeight = Math.min(56, Math.max(40, squareSize));
    for (const control of allControls()) {
      const wide = control === playersSelect || control === delaySelect;
      if (narrow) {
        control.size((boardSize - gap) / 2, tapHeight);
        control.style("font-size", `${tapHeight * 0.45}px`);
      } else {
        control.size(squareSize * (wide ? 2.5 : 1.7), squareSize * 0.8);
        control.style("font-size", `${squareSize * 0.4}px`);
      }
      control.style("padding", "0 4px");
      control.style("box-sizing", "border-box");
    }
  };

  // Reset: a new game. Closes the move list editor, and drops a pasted game
  // (the dev replay file starts over instead).
  const reset = () => {
    if (editing) closeEditor();
    if (!REPLAY_FILE) replay = null;
    startGame();
  };

  // Starts the game from the beginning: replaying `replay` first if there is
  // one, then under the Players setting
  const startGame = () => {
    console.log("Resetting Game");
    // initialize game
    state = newGame(MODE);
    positions = [state];
    viewing = null;
    selected = null;
    validList = [];
    history = [];
    turnSteps = [];
    hint = null;
    replayStep = 0;
    renderHistory();

    scheduleAI();

    updateStatus();
    p.redraw();
  };

  const drawBoard = (x, y) => {
    const live = viewing === null; // moves and hints only on the game as it stands
    const target = live && isTarget(y, x);
    const dark = (x + y) % 2 === 0;
    if (target) {
      p.fill(0, 0, 128);
    } else if (live && isHint(y, x)) {
      p.fill(...(dark ? SQUARE_COLORS.hintDark : SQUARE_COLORS.hintLight));
    } else if (wasMoved(y, x)) {
      p.fill(...(dark ? SQUARE_COLORS.movedDark : SQUARE_COLORS.movedLight));
    } else {
      p.fill(...(dark ? SQUARE_COLORS.dark : SQUARE_COLORS.light));
    }
    p.rect(
      x * squareSize + (x === 0 ? (x === boardPieces - 1 ? -1 : 1) : 0),
      y * squareSize + (y === 0 ? (y === boardPieces - 1 ? -1 : 1) : 0),
      squareSize - (x === 0 || x === boardPieces - 1 ? 1 : 0),
      squareSize - (y === 0 || y === boardPieces - 1 ? 1 : 0)
    );
    // Grid coordinates
    if (dark || target) {
      p.fill(0xff);
    } else {
      p.fill(0x80);
    }
    p.textSize(scaledText(18));
    if(x === 0){
      p.text(9 - y,1, (y+1) * squareSize - (squareSize / 2 - scaledText(6)))
    }
    if(y === boardPieces - 1){
      p.text(String.fromCharCode(65 + x), x * squareSize + (squareSize / 2 - scaledText(6)), (y+1) * squareSize - 1)
    }
  };

  // Finds a piece on the board and draws it
  const findAndDrawPiece = (x, y) => {
    const piece = shownState().board[y][x];
    drawPiece(x, y, piece);
  };

  // Draws the given piece at the coordinates provided in relation to squareSize,
  // onto the main canvas or onto an off-screen buffer `g`
  const drawPiece = (x, y, piece, g = p) => {
    // (no selection shown while stepping through the game)
    const [selectedX, selectedY] = (viewing === null && selected) || [];
    if (selectedX === x && selectedY === y) {
      g.stroke(0xff);
      g.strokeWeight(5); // 3
    }
    if (comparePieces(pieceTypes.red, piece)) {
      g.fill(0xff, 0x20, 0x20);
    } else if (comparePieces(pieceTypes.black, piece)) {
      g.fill(0x00, 0x00, 0x00);
    }
    if (piece !== pieceTypes.none) {
      // regular piece
      g.circle(
        x * squareSize + squareSize / 2,
        y * squareSize + squareSize / 2,
        pieceSize
      );

      // king piece
      if (piece > 2 && piece < 5) {
        g.fill(0xff);
        let offsetX = x * squareSize + squareSize / 2;
        let offsetY = y * squareSize + squareSize / 2;

        g.beginShape();
        for (var i = 0; i < 10; i++)
          g.vertex(kingCorners[i][0] * pieceSize + offsetX, kingCorners[i][1] * pieceSize + offsetY);
        g.endShape(p.CLOSE);
      }

      // slate piece
      if (piece > 4 && piece < 7) {
        g.fill(0xff);
        let offsetX = x * squareSize + squareSize / 2;
        let offsetY = y * squareSize + squareSize / 2;

        g.beginShape();
        for (var i = 0; i < 3; i++)
          g.vertex(slateCorners[i][0] * pieceSize + offsetX, slateCorners[i][1] * pieceSize + offsetY);
        g.endShape(p.CLOSE);
      }

      // granite piece
      if (piece > 6 && piece < 9) {
        g.fill(0xff);
        let offsetX = x * squareSize + squareSize / 2;
        let offsetY = y * squareSize + squareSize / 2;

        g.beginShape();
        for (var i = 0; i < 4; i++)
          g.vertex(
            graniteCorners[i][0] * pieceSize + offsetX,
            graniteCorners[i][1] * pieceSize + offsetY
          );
        g.endShape(p.CLOSE);
      }

      // return piece
      if (piece > 8) {
        g.fill(0xff);
        let offsetX = x * squareSize + squareSize / 2;
        let offsetY = y * squareSize + squareSize / 2;

        g.beginShape();
        for (var i = 0; i < 5; i++)
          g.vertex(
            returnCorners[i][0] * pieceSize + offsetX,
            returnCorners[i][1] * pieceSize + offsetY
          );
        g.endShape(p.CLOSE);
      }
    }
    g.noStroke();
  };

  // Why the game was called: a draw, or a win on pieces
  const drawText = () =>
    ({
      repetition: "same position three times",
      "no breaks": `${DRAW_AFTER} moves without a piece broken`,
      shuffling: `${shufflerOf(state) === pieceTypes.red ? "Red" : "Black"} moved a piece back and forth ${SHUFFLE_LIMIT} turns in a row`,
    })[drawReason(state)];

  // The name of a winning turn, from its notation: a crush that shatters
  // the Marble (B D8-E9^F9#) is a Marmornus, a Slate breaking it after its
  // Stenskred (S C3~E5xG7#) a Skredslag
  const winName = (turn = "") => {
    if (!turn.endsWith("#")) return null;
    if (turn.includes("^")) return "Marmornus";
    if (turn.startsWith("S ") && turn.includes("~") && turn.includes("x")) return "Skredslag";
    return null;
  };

  // "Red wins", "Marmornus! Black wins", "Black wins on pieces (9 to 3):
  // <why the game was called>", or "Draw: <why>"
  const resultText = (result) => {
    if (result === RESULT.draw) return `Draw: ${drawText()}`;
    const winner = result === RESULT.redWins ? "Red" : "Black";
    if (!endedOnPieces(state)) {
      const name = winName(history[history.length - 1]);
      return name ? `${name}! ${winner} wins` : `${winner} wins`;
    }
    const counts = pieceCounts(state.board);
    const loser = result === RESULT.redWins ? pieceTypes.black : pieceTypes.red;
    return `${winner} wins on pieces (${counts[result]} to ${counts[loser]}): ${drawText()}`;
  };

  const updateStatus = () => {
    let status;
    const result = gameResult(state);
    if (result !== RESULT.playing) {
      status = resultText(result);
    } else {
      const player = state.turn === pieceTypes.red ? "Red" : "Black";
      if (state.placeFrom) {
        const [y, x] = state.placeFrom;
        const piece = state.board[y][x];
        const kind =
          piece === pieceTypes.red || piece === pieceTypes.black
            ? "fallen Basalt"
            : "returned Basalt";
        // Crush choice when the side squares hold enemy pieces
        const crushing = state.board[y][x + 1] !== pieceTypes.none;
        status = crushing
          ? `${player}: choose which piece the ${kind} crushes.`
          : `${player}: move the ${kind} left or right.`;
      } else if (state.strikeFrom) {
        status = `${player}: break a piece with the Slate, or click the Slate to stay.`;
      } else {
        status = `${player} to move.`;
      }
    }

    if (viewing !== null) {
      // Stepping through: which position is shown, and how to get around
      status =
        viewing === 0
          ? "Viewing the starting position."
          : `Viewing ${rowName(viewing - 1)}: ${history[viewing - 1]}.`;
      status += "<br><small>← → step through the game, Home: the start, End or Esc: back to the game</small>";
    }
    if (editing) {
      status = "Editing the move list: paste or type a game, then press Run game.";
    }
    if (MODE === "survival" && !editing) status += `<br><small>${scoreText()}</small>`;
    if (replay || REPLAY_FILE) status += `<br><small>${replayStatus()}</small>`;
    if (hint && viewing === null) status += `<br><small>Hint: ${hint.text}</small>`;
    document.getElementById("status").innerHTML = status;
  };

  // Survival's score line: as of the position shown when stepping through
  const scoreText = () => {
    const shown = viewing === null ? positions : positions.slice(0, viewing + 1);
    const { pieces, piecePoints, turns, turnPoints, total } = survivalScore(shown);
    const over = viewing === null && gameResult(state) !== RESULT.playing;
    const taken = `${pieces} ${pieces === 1 ? "piece" : "pieces"} taken (${piecePoints})`;
    return `${over ? "Final score" : "Score"} ${total}: ${taken}, ${turns} turns survived (${turnPoints})`;
  };

  // Progress line under the status while replaying a file
  const replayStatus = () => {
    const escape = (text) =>
      text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const name = escape(replay?.name ?? REPLAY_FILE);
    if (!replay) return `Replay: loading ${name}`;
    const done = history.length;
    if (replayStep < replay.moves.length) {
      return `Replay of ${name}: ${rowName(done)} of ${Math.ceil(replay.turns / 2)} rows`;
    }
    const players = PLAYER_MODES[playerMode].label;
    if (replay.error) {
      return `Replay of ${name} stopped: ${escape(replay.error)}. Continuing from there (${players})`;
    }
    return `Replay of ${name} finished: ${Math.ceil(done / 2)} rows. Continuing (${players})`;
  };

  p.windowResized = () => {
    if (
      curWindowWidth !== window.innerWidth ||
      curWindowHeight !== window.innerHeight
    ) {
      resizeLayout();
      p.redraw();
    }
  };

  // Draws the piece key and instructions into a buffer the size of the side
  // panel. It's shifted left by the board's width so the same coordinates
  // work as on the main canvas.
  const buildSidePanel = () => {
    const g = p.createGraphics(squareSize * 3.5, boardSize);
    g.translate(-boardSize, 0);
    g.noStroke();

    // Piece key
    const pieceKey = [
      [pieceTypes.red, "Basalt", " Move: Diagonal Forward\n Break: Diagonal Forward\n Fall: Reach end of board"],
      [pieceTypes.blackReturn, "Basalt(Fallen)", " Move: Diagonal Backward\n Break: Diagonal Backward\n Rise: Reach end of board"],
      [pieceTypes.redSlate, "Slate", " Move: All Diagonals\n Break: All Diagonals\n Stenskred: Jump friendly piece"],
      [pieceTypes.blackGranite, "Granite", " Move: Orthogonally\n Break: All Directions"],
      [pieceTypes.redMarble, "Marble", " Move: All Directions\n Break: All Directions"],
    ];
    for (let y = 0; y < 5; y++) {
      drawPiece(boardPieces, y, pieceKey[y][0], g);
      g.fill("black");
      g.textSize(scaledText(20));
      g.text(
        pieceKey[y][1],
        (boardPieces + 1) * squareSize,
        (y + 1) * squareSize - (squareSize / 3 * 2)
      );
      g.textSize(scaledText(14));
      g.text(
        pieceKey[y][2],
        (boardPieces + 1) * squareSize,
        (y + 1) * squareSize - (squareSize / 16 * 7)
      );
    }

    // Under the piece key: the objective, then a link to the guide for the
    // full rules (the link's box is kept for mousePressed)
    const left = (boardPieces + 0.1) * squareSize;
    const width = squareSize * 3.3;
    let y = 5 * squareSize; // the piece key fills the first five rows
    // Writes text word-wrapped to the panel's width, one line at a time
    const wrapped = (text, size, indent = 0) => {
      g.textSize(scaledText(size));
      let line = "";
      const lines = [];
      for (const word of text.split(" ")) {
        const longer = line ? `${line} ${word}` : word;
        if (line && g.textWidth(longer) > width - indent) {
          lines.push(line);
          line = word;
        } else {
          line = longer;
        }
      }
      lines.push(line);
      for (const l of lines) {
        y += scaledText(size * 1.15);
        g.text(l, left + indent, y);
      }
    };
    wrapped("Objective:", 22);
    for (const line of [
      "Shatter your opponent's Marble.",
      "Break pieces by jumping over them.",
    ]) {
      wrapped(line, 18, squareSize * 0.1);
      y += scaledText(4); // a gap between the lines, as some wrap
    }
    y += scaledText(12);
    g.fill("#0645ad");
    const top = y;
    wrapped("For a more in-depth look at the rules see the Rules & Strategy Guide", 18);
    guideLink = { top: top + scaledText(4), bottom: y + scaledText(6) };
    return g;
  };

  // Runs draw(), e.g. buildSidePanel, as if a square were `unit` pixels
  const atScale = (unit, draw) => {
    const saved = [squareSize, pieceSize, boardSize];
    squareSize = unit;
    pieceSize = (unit * 3) / 4;
    boardSize = boardPieces * unit;
    try {
      return draw();
    } finally {
      [squareSize, pieceSize, boardSize] = saved;
    }
  };

  // Over the side panel's guide link
  const overGuideLink = () =>
    guideLink !== null &&
    p.mouseX >= boardSize &&
    p.mouseX < p.width &&
    p.mouseY >= guideLink.top &&
    p.mouseY <= guideLink.bottom;

  // A pointing hand over the guide link, as over a link on the page
  p.mouseMoved = () => {
    p.cursor(overGuideLink() ? "pointer" : "default");
  };

  p.draw = () => {
    updateMoved();
    p.clear();
    p.stroke("black");
    p.square(1, 1, boardSize - 2);
    p.noStroke();

    for (let x = 0; x < boardPieces; x++) {
      for (let y = 0; y < boardPieces; y++) {
        drawBoard(x, y);
        findAndDrawPiece(x, y);
      }
    }

    // Piece key and instructions never change, so they're drawn once into
    // an off-screen buffer and copied in (rebuilt after a resize)
    // (narrow: the key is under the board instead, built in resizeLayout)
    if (!narrowLayout) {
      if (!sidePanel) sidePanel = buildSidePanel();
      p.image(sidePanel, boardSize, 0);
    }
  };

  /* PLAYING THE GAME */

  p.mousePressed = () => {
    const x = p.floor(p.mouseX / squareSize);
    const y = p.floor(p.mouseY / squareSize);
    // The guide link under the piece key opens the guide in a new tab
    if (overGuideLink()) {
      window.open(GUIDE_URL, "_blank");
      return;
    }
    if (viewing !== null) return; // looking at an earlier position
    if (editing) return; // the game waits while the move list is edited
    if (gameResult(state) !== RESULT.playing) return;
    if (replaying()) return; // the replay plays both sides
    if (isAITurn()) return; // the AI's pieces aren't the player's to move
    if (y < 0 || y >= boardPieces || x < 0 || x >= boardPieces) return;
    // During a capture chain, while a falling/returning piece is placed, or
    // after a Stenskred that can capture, that piece stays selected
    const pieceLocked =
      (state.chainFrom || state.placeFrom || state.strikeFrom) !== null;

    if (selected && isTarget(y, x)) {
      // a highlighted square: usually empty, or an enemy piece a falling
      // Basalt can crush
      const [selectedX, selectedY] = selected;
      makeMove([selectedY, selectedX, y, x]);
    } else if (state.board[y][x] === pieceTypes.none) {
      //square selected is empty
      if (!selected) return;
      playSound("illegal"); // the selected piece can't move there
      if (!pieceLocked) {
        //deselect selection
        selected = null;
        validList = [];
      }
    } else {
      if (normalize(state.board[y][x]) === state.turn && !pieceLocked) {
        selected = [x, y];
        validList = targetsFrom(state, y, x);
      } else {
        // a square the selected piece can't move to
        if (selected) playSound("illegal");
        if (!pieceLocked) {
          selected = null;
          validList = [];
        }
      }
    }

    updateStatus();
    p.redraw();
  };

  // Plays a move ([fromY, fromX, toY, toX]) and hands over to the AI if
  // it's the AI's turn next
  // `auto`: played by the AI or a replay, not clicked
  const makeMove = (move, auto = false) => {
    hint = null; // a hint is for the position it was asked in
    const before = state;
    state = applyMove(state, move);

    // Sounds, a little apart when there's more than one (a capture that
    // ends in a fall). AI and replay moves are silent with no delay, as
    // they'd come too fast to follow.
    if (!auto || aiDelay >= 250) {
      moveSounds(before, move, state).forEach((event, i) => playSound(event, i * 0.15));
    }

    // Record the turn once it's over (after any chain jumps or fall choice)
    turnSteps.push({ before, move, after: state });
    if (state.turn !== before.turn) {
      history.push(describeTurn(turnSteps));
      positions.push(state);
      turnSteps = [];
      renderHistory();
    }

    const pending = state.chainFrom || state.placeFrom || state.strikeFrom;
    if (pending) {
      // Capture chain: the same piece must jump again. Fall/return: the
      // piece must move left or right (or choose a piece to crush). After a
      // Stenskred: the Slate may capture, or stay (its own square).
      const [y, x] = pending;
      selected = [x, y];
      validList = targetsFrom(state, y, x);
      scheduleAI();
      p.redraw();
      updateStatus();
      return;
    }

    selected = null;
    validList = [];
    scheduleAI();
    p.redraw();
    updateStatus();
  };

  // Fills the move list: one numbered row per Red/Black pair of turns, plus
  // the result once the game is over. Keeps it scrolled to the newest move
  // unless the player has scrolled up to read earlier ones.
  const renderHistory = () => {
    updateHistoryButton();
    const list = document.getElementById("history-list");
    const atBottom =
      list.scrollHeight - list.scrollTop - list.clientHeight < 5;

    // Each move is clickable: it shows the position after it (data-turn: the
    // number of turns played by then); the one being viewed is marked
    const table = document.createElement("table");
    const moveCell = (row, i) => {
      const cell = row.insertCell();
      if (i >= history.length) return;
      cell.textContent = history[i];
      cell.dataset.turn = i + 1;
      cell.title = "Show the board after this move";
      if (viewing === i + 1) cell.classList.add("viewing");
    };
    for (let i = 0; i < history.length; i += 2) {
      const row = table.insertRow();
      row.insertCell().textContent = `${i / 2 + 1}.`;
      moveCell(row, i);
      moveCell(row, i + 1);
    }
    list.replaceChildren(table);

    const result = gameResult(state);
    if (result !== RESULT.playing) {
      const line = document.createElement("div");
      line.textContent = resultText(result);
      list.append(line);
    }

    if (viewing !== null) list.querySelector(".viewing")?.scrollIntoView({ block: "nearest" });
    else if (atBottom) list.scrollTop = list.scrollHeight;
  };

  // Shows the position after `turns` turns (0: the start), or the game as it
  // stands for null or the latest turn
  const viewTurn = (turns) => {
    if (editing) return;
    viewing = turns === null || turns >= history.length ? null : turns;
    renderHistory();
    updateStatus();
    p.redraw();
  };

  /* SOUND */

  const showSoundSetting = () => {
    document.getElementById("sound-toggle").textContent = soundOn ? "Sound: on" : "Sound: off";
  };

  // Sound on or off (S), kept between visits
  const toggleSound = () => {
    soundOn = !soundOn;
    try {
      localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off");
    } catch {
      // storage unavailable: the setting lasts until the page closes
    }
    showSoundSetting();
  };

  /* EDITING THE MOVE LIST */

  // The button under the move list: "Load/paste game" before any move,
  // "Edit move list" once there are moves, "Run game" while editing
  const updateHistoryButton = () => {
    const button = document.getElementById("history-button");
    if (editing) button.textContent = "Run game";
    else if (history.length || turnSteps.length) button.textContent = "Edit move list";
    else button.textContent = "Load/paste game";
    button.title = editing
      ? "Play this game from the start"
      : "Edit the moves as text, or paste a game";
  };

  // The game as text for the editor: the move list, one numbered row per
  // pair of turns, as the replay reader reads it. While a pasted game is
  // still replaying, or it stopped at a turn it couldn't play and nothing has
  // been played since, its own text instead, so a typo can be fixed.
  const moveListText = () => {
    if (
      replay?.text &&
      (replaying() || (replay.error && history.length === replay.turns && !turnSteps.length))
    ) {
      return replay.text;
    }
    const rows = [];
    for (let i = 0; i < history.length; i += 2) {
      rows.push(`${i / 2 + 1}.\t${history[i]}${history[i + 1] ? `\t${history[i + 1]}` : ""}`);
    }
    return rows.length ? `${rows.join("\n")}\n` : "";
  };

  // Opens the move list as text to edit or paste a game into. The game
  // waits (no AI moves, replay moves or board clicks) until it's run.
  const editMoveList = () => {
    editing = true;
    viewing = null;
    clearTimeout(aiTimer);
    aiTimer = null;
    const text = document.getElementById("history-edit");
    text.value = moveListText();
    text.hidden = false;
    document.getElementById("history-list").hidden = true;
    updateHistoryButton();
    updateStatus();
    p.redraw();
    text.focus();
  };

  // Closes the editor and shows the move list again
  const closeEditor = () => {
    editing = false;
    document.getElementById("history-edit").hidden = true;
    document.getElementById("history-list").hidden = false;
  };

  // Run game: plays the edited text from the start, one move per AI delay,
  // as a replay; then the game carries on under the Players setting. Empty
  // text starts a new game.
  const runMoveList = () => {
    const text = document.getElementById("history-edit").value;
    closeEditor();
    const played = replayInMode(text);
    if (played.turns === 0 && !played.error) {
      replay = text.trim()
        ? { ...played, error: "no moves found in the text", name: "the pasted game", text }
        : null;
    } else {
      replay = { ...played, name: "the pasted game", text };
    }
    startGame();
  };

  /* AI FUNCTIONS */

  // Whether moves still come from the replay file (or it's still loading)
  // Whether moves still come from a replay (or the dev file is still loading)
  const replaying = () =>
    replay !== null ? replayStep < replay.moves.length : REPLAY_FILE !== null;

  const isAITurn = () =>
    !replaying() && PLAYER_MODES[playerMode].ai.includes(state.turn);

  // Hint button (H): suggests a turn for the player to move and highlights
  // every square on its path (a capture chain or fall in full). Only on a
  // person's turn while playing. In the middle of a turn, it suggests the
  // rest of it.
  const showHint = () => {
    if (gameResult(state) !== RESULT.playing || replaying() || isAITurn()) return;
    if (viewing !== null || editing) return; // looking back, or editing the moves
    const steps = [];
    let next = state;
    do {
      const move = suggestMove(next);
      const before = next;
      next = applyMove(before, move);
      steps.push({ before, move, after: next });
    } while (next.turn === state.turn && gameResult(next) === RESULT.playing);
    const text = describeTurn(steps);
    hint = { squares: notationSquares(text), text };
    updateStatus();
    p.redraw();
  };

  // If the AI is to move, plays its move after the chosen delay (or, when
  // replaying a file, the file's next move). Any move still waiting from
  // before is cancelled (e.g. after a reset).
  const scheduleAI = () => {
    clearTimeout(aiTimer);
    aiTimer = null;
    if (editing) return; // the game waits while the move list is edited
    if (replaying()) {
      if (!replay) return; // still loading
      aiTimer = setTimeout(() => {
        aiTimer = null;
        makeMove(replay.moves[replayStep++], true);
      }, aiDelay);
      return;
    }
    if (!isAITurn() || gameResult(state) !== RESULT.playing) return;
    aiTimer = setTimeout(() => {
      aiTimer = null;
      const { difficulty, style, ...pieces } = preferences[state.turn];
      makeMove(
        computerMove(state, state.turn, difficulty, style, Math.random, pieces),
        true
      );
    }, aiDelay);
  };
};
new p5(sketch);
