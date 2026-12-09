// A trail surveyed from the valley floor to the high shoulder. The two
// controls and the end of each traverse use fractions of the panorama width.
const approach = [.07, 401];
const traverses = [
  [[.10, 398], [.15, 388], [.22, 386]],
  [[.30, 383], [.34, 364], [.43, 360]],
  [[.51, 356], [.59, 340], [.69, 329]],
  [[.78, 319], [.83, 316], [.83, 301]],
  [[.83, 284], [.70, 276], [.62, 265]],
  [[.55, 253], [.45, 236], [.37, 232]],
  [[.27, 228], [.17, 226], [.16, 211]],
  [[.15, 198], [.22, 191], [.28, 185]],
  [[.35, 182], [.42, 164], [.48, 159]],
  [[.53, 154], [.58, 154], [.63, 151]],
  [[.80, 148], [.85, 138], [.81, 123]],
  [[.79, 112], [.74, 103], [.67, 95]],
  [[.61, 89], [.56, 73], [.51, 67]],
];

// The upper ridge can continue beyond the illustrated shoulder.
const upperRidge = [
  [[.49, -1], [.46, -4], [.43, -8]],
  [[.25, -28], [.16, -30], [.16, -47]],
  [[.16, -62], [.26, -66], [.36, -70]],
  [[.46, -74], [.67, -77], [.73, -94]],
  [[.78, -110], [.58, -118], [.49, -123]],
];

function traverse(index) {
  if (index < traverses.length) return traverses[index];
  const uphill = index - traverses.length;
  const level = 67 - Math.floor(uphill / upperRidge.length) * 123;
  return upperRidge[uphill % upperRidge.length].map(([x, y]) => [x, level + y]);
}

const pair = ({ x, y }) => x + " " + y;
const curve = ([start, ...control]) => "M" + pair(start) + " C" + control.map(pair).join(" ");
const shelf = (edge, points, offsets) => {
  const bank = points.map(({ x, y }, index) => ({ x, y: y + offsets[index] })).reverse();
  const [end, ...controls] = bank;
  return edge + " L" + pair(end) + " C" + controls.map(pair).join(" ") + " Z";
};

export function surveyMountain(releases, width) {
  const stretch = 1 + Math.max(0, Math.min(1, (880 - width) / 540)) * .32;
  const last = traverse(releases.length).at(-1)[1];
  const lift = Math.min(112, Math.max(0, (traverses.length - releases.length) * 14));
  const shift = Math.max(-lift, 52 - last);
  const height = Math.ceil(Math.max(390, 440 + shift) * stretch);
  const project = ([x, y]) => ({
    x: Math.round(x * width * 10) / 10,
    y: Math.round((y + shift) * stretch * 10) / 10,
  });

  let start = project(approach);
  const ridges = Array.from({ length: releases.length + 1 }, (_, index) => {
    const points = [start, ...traverse(index).map(project)];
    const edge = curve(points);
    const end = points.at(-1);
    start = end;
    return {
      end,
      edge,
      bench: shelf(edge, points, [-4, -8, -3, -4]),
      face: shelf(edge, points, [8, 15, 8, 8]),
    };
  });
  const landmarks = releases.map((item, index) => {
    const { end } = ridges[index];
    // On wide maps the label at the western switchback clears its incoming trail.
    const labelOnLeft = end.x > width * .46
      ? index !== 9 && index !== 12
      : index === 6 && width >= 800;
    return { ...end, item, labelSide: labelOnLeft ? "left" : "right" };
  });

  return { height, landmarks, ridges, shift, stretch };
}
