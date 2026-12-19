// The game's sounds: synthesized ones (synth.js) and two recorded ones from
// Kenney's CC0 packs (see LICENSE-kenney.txt), on one audio context.
//   move       Slate clack (synthesized)
//   break      Chips stack (recorded), once per piece broken
//   fall       Drop (synthesized): a Basalt falls or a Fallen Basalt returns
//   stenskred  Swish (synthesized)
//   shatter    Burst (synthesized): the game is won
//   called     Gong (synthesized): a draw, or a win on pieces
//   illegal    Mining (recorded): a click on a square the piece can't move to
// To swap a sound, change SOURCES: a recorded file's URL, or "synth".

import { synthRecipes } from "./synth.js";
import breakUrl from "./break-chips-stack.mp3";
import illegalUrl from "./illegal-mining.mp3";

const SOURCES = {
  move: "synth",
  break: breakUrl,
  fall: "synth",
  stenskred: "synth",
  shatter: "synth",
  called: "synth",
  illegal: illegalUrl,
};

export function createGameSounds(volume = 0.7) {
  let ac = null;
  let master = null;
  let recipes = null;
  const buffers = {}; // event: decoded recorded sound, once loaded

  // The audio context. Browsers only allow sound after the player has
  // clicked or pressed a key, so it's made by unlock(), from such an event.
  const unlock = () => {
    try {
      if (!ac) {
        ac = new AudioContext();
        master = ac.createGain();
        master.gain.value = volume;
        master.connect(ac.destination);
        recipes = synthRecipes(ac, master);
        for (const [event, source] of Object.entries(SOURCES)) {
          if (source === "synth") continue;
          fetch(source)
            .then((response) => response.arrayBuffer())
            .then((data) => ac.decodeAudioData(data))
            .then((buffer) => (buffers[event] = buffer))
            .catch(() => {}); // can't load: that sound stays silent
        }
      }
      if (ac.state === "suspended") ac.resume();
    } catch {
      // no audio available: the game plays silently
    }
  };

  return {
    unlock,
    // Plays an event's sound `delay` seconds from now. Silent until unlocked.
    play(event, delay = 0) {
      if (!ac || ac.state !== "running") return;
      const t = ac.currentTime + 0.01 + delay;
      if (SOURCES[event] === "synth") {
        recipes[event](t);
      } else if (buffers[event]) {
        const source = ac.createBufferSource();
        source.buffer = buffers[event];
        source.connect(master);
        source.start(t);
      }
    },
  };
}
