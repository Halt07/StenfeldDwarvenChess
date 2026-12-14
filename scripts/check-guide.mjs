// Plays every example board in guide.html through the game's rules and
// notation reader, and reports any whose script doesn't work.
// Run with: pnpm check-guide
import { readFileSync } from "fs";
import { readBoardScript } from "../src/miniBoard.js";

const html = readFileSync(new URL("../guide.html", import.meta.url), "utf8").replace(/<!--[\s\S]*?-->/g, "");
const boards = [...html.matchAll(/<pre class="board">([\s\S]*?)<\/pre>/g)].map((m) => m[1]);
let failed = 0;
for (const [i, script] of boards.entries()) {
  const { error, frames, turns } = readBoardScript(script);
  const first = script.trim().split("\n").filter((l) => !/^(red|black)\s*:|^start$/i.test(l.trim()))[0]?.trim();
  if (error) {
    failed++;
    console.log(`Board ${i + 1} (${first}): ${error}`);
  } else {
    console.log(`Board ${i + 1} ok: ${turns.length} turns, ${frames.length} frames (${first ?? "position only"})`);
  }
}
console.log(failed ? `${failed} of ${boards.length} boards failed` : `All ${boards.length} boards play`);
process.exit(failed ? 1 : 0);
