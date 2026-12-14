// The white shapes drawn on each piece, as corners relative to the piece's
// centre (multiply by the piece's size): a star on the Marble, a triangle on
// the Slate, a diamond on the Granite, a pentagon on a Fallen Basalt. Shared
// by the game and the Rules & Strategy Guide's boards.

export const kingCorners = new Array(10);

for (var i = 0; i < 10; i++) {
  let theta = ((-18 + 36 * i) * Math.PI) / 180;
  var scale = i % 2 === 0 ? 2 : 5;
  kingCorners[i] = [
    Math.cos(theta) / scale,
    Math.sin(theta) / scale,
  ];
}

export const slateCorners = new Array(3);

for (var i = 0; i < 3; i++) {
  let theta = ((30 + 120 * i) * Math.PI) / 180;
  var scale = 2;
  slateCorners[i] = [
    Math.cos(theta) / scale,
    Math.sin(theta) / scale,
  ];
}

export const graniteCorners = new Array(4);

for (var i = 0; i < 4; i++) {
  let theta = ((-90 + 90 * i) * Math.PI) / 180;
  var scale = i % 2 === 0 ? 2 : 5;
  graniteCorners[i] = [
    Math.cos(theta) / scale,
    Math.sin(theta) / scale,
  ];
}

export const returnCorners = new Array(5);

for (var i = 0; i < 5; i++) {
  let theta = ((-90 + 72 * i) * Math.PI) / 180;
  var scale = 5;
  returnCorners[i] = [
    Math.cos(theta) / scale,
    Math.sin(theta) / scale,
  ];
}
