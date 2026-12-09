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
  [[.27, 228], [.17, 226], [.16, 211], { side: "left", minWidth: 800 }],
  [[.15, 198], [.22, 191], [.28, 185]],
  [[.35, 182], [.42, 164], [.48, 159]],
  [[.53, 154], [.58, 154], [.63, 151], { side: "right" }],
  [[.80, 148], [.85, 138], [.81, 123]],
  [[.79, 112], [.74, 103], [.67, 95]],
  [[.61, 89], [.56, 73], [.51, 67], { side: "right" }],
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
  if (index < traverses.length) {
    const [first, second, end, label] = traverses[index];
    return { controls: [first, second, end], label };
  }
  const uphill = index - traverses.length;
  const ridge = Math.floor(uphill / upperRidge.length);
  const level = traverses.at(-1)[2][1] - ridge * 123;
  const controls = upperRidge[uphill % upperRidge.length].map(([x, y]) => [ridge % 2 ? 1 - x : x, level + y]);
  return { controls };
}

const round = value => Math.round(value * 10) / 10;
const pair = ({ x, y }) => x + " " + y;
const curve = ([start, ...control]) => "M" + pair(start) + " C" + control.map(pair).join(" ");
const shelf = (edge, points, offsets) => {
  const bank = points.map(({ x, y }, index) => ({ x, y: y + offsets[index] })).reverse();
  const [end, ...controls] = bank;
  return edge + " L" + pair(end) + " C" + controls.map(pair).join(" ") + " Z";
};

function labelSideAt(x, width, label, goldApproach) {
  const room = side => side === "left" ? x : width - x;
  const defaultSide = x > width * .46 ? "left" : "right";
  const preferred = label && width >= (label.minWidth ?? 0) ? label.side : defaultSide;
  if (goldApproach !== undefined && goldApproach !== x) {
    const outside = goldApproach > x ? "left" : "right";
    if (room(outside) >= 84) return outside;
  }
  return room(preferred) >= 104 ? preferred : preferred === "left" ? "right" : "left";
}

function landmarkFootprint(x, side, size) {
  const marker = { left: x - 14.5, right: x + 14.5, halfHeight: 14.5 };
  if (!size) return [marker];
  const anchor = side === "left" ? x - 24 : x + 24;
  const label = side === "left"
    ? { left: anchor - size.width, right: anchor, halfHeight: size.height / 2 }
    : { left: anchor, right: anchor + size.width, halfHeight: size.height / 2 };
  return [marker, label];
}

function clearElevation(authoredY, footprint, lowerLandmarks) {
  let y = authoredY;
  for (const lower of lowerLandmarks) {
    for (const box of footprint) {
      for (const neighbor of lower.footprint) {
        if (box.left < neighbor.right && neighbor.left < box.right) {
          y = Math.min(y, lower.y - neighbor.halfHeight - box.halfHeight - 1);
        }
      }
    }
  }
  return y;
}

export function surveyMountain(targets, width, labelSizes, currentTargetId) {
  const stretch = 1 + Math.max(0, Math.min(1, (880 - width) / 540)) * .32;
  const project = ([x, y]) => ({ x: round(x * width), y: y * stretch });
  const landmarks = [];
  const curves = [];
  const active = targets.findIndex(item => item.id === currentTargetId);
  let authoredStart = project(approach);
  let start = authoredStart;

  for (let index = 0; index <= targets.length; index++) {
    const { controls, label } = traverse(index);
    const [first, second, authoredEnd] = controls.map(project);
    const item = targets[index];
    let goldApproach;
    if (active >= 0 && active < targets.length - 1) {
      if (index === active) goldApproach = project(traverse(index + 1).controls[1]).x;
      if (index === active + 1) goldApproach = first.x;
    }
    const labelSide = labelSideAt(authoredEnd.x, width, label, goldApproach);
    const footprint = item ? landmarkFootprint(authoredEnd.x, labelSide, labelSizes?.get(item.id)) : [];
    const startRise = authoredStart.y - start.y;
    const y = clearElevation(authoredEnd.y - startRise, footprint, landmarks);
    const end = { x: authoredEnd.x, y };
    const addedRise = authoredEnd.y - startRise - y;
    const control = point => ({
      ...point,
      y: point.y - startRise - addedRise * ((authoredStart.y - point.y) / (authoredStart.y - authoredEnd.y)),
    });
    curves.push([start, control(first), control(second), end]);
    if (item) landmarks.push({ ...end, item, labelSide, footprint });
    authoredStart = authoredEnd;
    start = end;
  }

  // Shift a short route into the panorama. On long routes, track the highest
  // actual landmark (including its label) so expansion happens inside the scroll area.
  const continuationY = curves.at(-1).at(-1).y;
  const shoulderY = traverse(traverses.length).controls.at(-1)[1];
  const lift = Math.min(154, Math.max(0, (continuationY / stretch - shoulderY) * .8));
  const shift = Math.max(
    -lift,
    52 - continuationY / stretch,
    ...landmarks.map(({ y, footprint }) => (Math.max(...footprint.map(box => box.halfHeight)) + 8 - y) / stretch),
  );
  const translate = point => ({ ...point, y: round(point.y + shift * stretch) });
  const height = Math.ceil(Math.max(
    Math.max(390, 440 + shift) * stretch,
    ...landmarks.map(({ y, footprint }) => y + shift * stretch + Math.max(...footprint.map(box => box.halfHeight)) + 8),
  ));
  const ridges = curves.map(points => {
    const translated = points.map(translate);
    const edge = curve(translated);
    return {
      edge,
      bench: shelf(edge, translated, [-4, -8, -3, -4]),
      face: shelf(edge, translated, [8, 15, 8, 8]),
    };
  });

  return {
    height,
    landmarks: landmarks.map(({ x, y, item, labelSide }) => ({ ...translate({ x, y }), item, labelSide })),
    ridges,
    shift,
    stretch,
  };
}
