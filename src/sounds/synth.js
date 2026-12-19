// Synthesized game sounds: the backup set, made in code with the Web Audio
// API (no sound files). Chosen on 2026-12-18 from the sound preview page:
//   move       Slate clack       crisp stone on stone
//   break      Chip and scatter  a small burst of flying chips (once per jump)
//   fall       Drop              a falling whistle, then a landing
//   stenskred  Swish             a rush of air, then landing
//   shatter    Burst             a bright shattering spray (the game is won)
//   called     Gong              deep and long (a draw, or a win on pieces)
// The game uses most of these through src/sounds/index.js, which plays them
// on its own audio context with synthRecipes; createSynthSounds plays the
// whole set by itself.
//
// Usage:
//   import { createSynthSounds } from "./sounds/synth.js";
//   const sounds = createSynthSounds();
//   sounds.play("move");          // call from a click or key handler first:
//   sounds.setVolume(0.5);        // browsers start audio only after the
//                                 // player has interacted with the page

export const SOUND_EVENTS = ["move", "break", "fall", "stenskred", "shatter", "called"];

// The recipes, played on audio context `ac` into node `master`: an object
// of functions from SOUND_EVENTS name to (startTime) => void
export function synthRecipes(ac, master) {
  const noiseBuffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  // A gain that rises to `peak` in `attack` seconds, then dies away over `decay`
  const envelope = (t, peak, attack, decay) => {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(master);
    return g;
  };

  // Filters, in order: [type, frequency, Q], or [type, [from, to, seconds], Q]
  // for a frequency sweep
  const filterChain = (t, specs, end) => {
    let node = end;
    for (const [type, frequency, q = 1] of [...specs].reverse()) {
      const filter = ac.createBiquadFilter();
      filter.type = type;
      filter.Q.value = q;
      if (Array.isArray(frequency)) {
        const [from, to, seconds] = frequency;
        filter.frequency.setValueAtTime(from, t);
        filter.frequency.exponentialRampToValueAtTime(to, t + seconds);
      } else {
        filter.frequency.value = frequency;
      }
      filter.connect(node);
      node = filter;
    }
    return node;
  };

  // A burst of filtered noise
  const noise = (t, specs, peak, attack, decay) => {
    const source = ac.createBufferSource();
    source.buffer = noiseBuffer;
    source.connect(filterChain(t, specs, envelope(t, peak, attack, decay)));
    source.start(t, Math.random() * 0.5);
    source.stop(t + attack + decay + 0.05);
  };

  // A tone gliding from f0 to f1 as it fades
  const tone = (t, type, f0, f1, peak, attack, decay) => {
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
    osc.connect(envelope(t, peak, attack, decay));
    osc.start(t);
    osc.stop(t + attack + decay + 0.05);
  };

  // Stone on stone: a band of noise with a short, falling triangle tone
  const clack = (t, band = 1500, pitch = 620, level = 1) => {
    noise(t, [["bandpass", band, 3]], level, 0.001, 0.06);
    tone(t, "triangle", pitch, pitch * 0.78, 0.35 * level, 0.001, 0.05);
  };

  return {
    // Slate clack
    move: (t) => clack(t),

    // Chip and scatter
    break: (t) => {
      noise(t, [["bandpass", 2500, 1.2]], 0.8, 0.001, 0.15);
      for (let i = 0; i < 5; i++) {
        const f = 1500 + Math.random() * 2000;
        tone(t + Math.random() * 0.15, "sine", f, f, 0.12, 0.001, 0.1);
      }
      for (let i = 0; i < 5; i++) {
        noise(t + 0.04 + Math.random() * 0.2, [["bandpass", 1500 + Math.random() * 1500, 3]], 0.5, 0.001, 0.03);
      }
    },

    // Drop
    fall: (t) => {
      tone(t, "sine", 900, 200, 0.3, 0.005, 0.14);
      tone(t + 0.15, "sine", 120, 60, 0.8, 0.003, 0.18);
    },

    // Swish
    stenskred: (t) => {
      noise(t, [["bandpass", [600, 3500, 0.15], 2]], 0.6, 0.05, 0.1);
      clack(t + 0.15, 1500, 620, 0.8);
    },

    // Burst
    shatter: (t) => {
      noise(t, [["highpass", 3000]], 0.8, 0.001, 0.25);
      for (let i = 0; i < 10; i++) {
        const f = 2000 + Math.random() * 4000;
        tone(t + Math.random() * 0.25, "sine", f, f, 0.15, 0.001, 0.2);
      }
    },

    // Gong
    called: (t) => {
      for (const [f, peak] of [[110, 0.5], [222, 0.25], [331, 0.15]]) {
        tone(t, "sine", f, f * 0.99, peak, 0.01, 1.8);
      }
      noise(t, [["lowpass", 600]], 0.2, 0.002, 0.2);
    },
  };
}

// Plays the whole synthesized set on an audio context of its own
export function createSynthSounds(volume = 0.7) {
  let ac = null;
  let master = null;
  let recipes = null;

  // The audio context, made on first use (after a click or key press)
  const audio = () => {
    if (!ac) {
      ac = new AudioContext();
      master = ac.createGain();
      master.gain.value = volume;
      master.connect(ac.destination);
      recipes = synthRecipes(ac, master);
    }
    if (ac.state === "suspended") ac.resume();
    return ac;
  };

  return {
    // Plays one of SOUND_EVENTS, `delay` seconds from now. Does nothing if
    // the browser has no audio.
    play(event, delay = 0) {
      try {
        const a = audio();
        recipes[event]?.(a.currentTime + 0.02 + delay);
      } catch {
        // no audio available: play silently
      }
    },
    setVolume(value) {
      volume = value;
      if (master) master.gain.value = value;
    },
  };
}
