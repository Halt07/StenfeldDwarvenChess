// The Rules & Strategy Guide (guide.html): its tabs, and the example boards.

import { mountMiniBoard } from "./miniBoard.js";

const sections = [...document.querySelectorAll("section")];
const links = [...document.querySelectorAll("nav a")];

// Shows the section named in the address (#pieces, #strategy, ...), or the
// first; the address keeps the tab, so it can be linked to and survives a
// reload. (Sections are named by data-tab, not id, so the browser doesn't
// scroll down to them.)
const showSection = () => {
  const id = location.hash.slice(1);
  const current = sections.find((s) => s.dataset.tab === id) ?? sections[0];
  for (const section of sections) section.classList.toggle("active", section === current);
  for (const link of links) link.classList.toggle("active", link.hash === `#${current.dataset.tab}`);
};
window.addEventListener("hashchange", showSection);
// Switching tabs keeps the page where it is instead of jumping to the section
for (const link of links) {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    history.replaceState(null, "", link.hash);
    showSection();
  });
}
showSection();

for (const board of document.querySelectorAll("pre.board")) mountMiniBoard(board);
