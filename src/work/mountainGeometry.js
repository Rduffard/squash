export function position({ x, y }) {
  return `${x} ${y}`;
}

function ascent(from, to) {
  const rise = from.y - to.y;
  const traverse = to.x - from.x;
  // Both ends turn uphill before the next traverse changes direction.
  return `C${from.x} ${from.y - rise * .36} ${to.x - traverse * .07} ${to.y + rise * .55} ${position(to)}`;
}

export function mountainRoute(releases, width) {
  const compact = width < 560;
  const margins = compact ? 210 : 220;
  const height = Math.max(compact ? 584 : 632, margins + Math.max(1, releases.length) * (compact ? 68 : 62));
  const baseY = height - 47;
  const summitY = 91;
  const base = { x: width * .52, y: baseY };
  const points = releases.map((item, index) => {
    const climb = (index + 1) / releases.length;
    const side = index % 2 ? -1 : 1;
    const reach = (compact ? .26 : .235) * (1 - climb * .54);
    const center = .5 + climb * .045;
    return {
      item,
      x: width * (center + reach * side * (index === releases.length - 1 ? .52 : 1)),
      y: baseY - climb * (baseY - summitY),
      labelSide: (side > 0) !== compact ? "right" : "left",
    };
  });
  return { height, points, base };
}

function cliffFace(curve, lower, upper) {
  return `${curve} L${position(upper)} L${position(lower)} Z`;
}

export function shoulder(width, y, height, right) {
  const descent = (y - 91) / (height - 138);
  const reach = .105 + (right ? .32 : .37) * Math.pow(Math.max(0, descent), .78);
  return { x: width * (.55 + (right ? reach : -reach)), y: y + (right ? 12 : 0) };
}

export function mountainFaces(points, base, width, height) {
  const fromShoulder = (point, right) => shoulder(width, point.y, height, right);
  return points.map((point, index) => {
    const from = points[index - 1] ?? base;
    const via = { x: width * .29, y: base.y - (base.y - point.y) * .46 };
    const climb = points.length === 1 ? `${ascent(from, via)} ${ascent(via, point)}` : ascent(from, point);
    const curve = `M${position(from)} ${climb}`;
    return {
      ...point, curve,
      left: cliffFace(curve, fromShoulder(from, false), fromShoulder(point, false)),
      right: cliffFace(curve, fromShoulder(from, true), fromShoulder(point, true)),
    };
  });
}
