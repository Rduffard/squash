import React, { useId } from "react";

function approach(from, to) {
  const dx = to.x - from.x;
  const rise = from.y - to.y;
  if (rise < 20) {
    return `M${from.x} ${from.y} C${from.x + dx * .4} ${from.y},${to.x - dx * .42} ${to.y},${to.x} ${to.y}`;
  }
  const turn = Math.min(dx * .15, rise * .65);
  const bend = from.x + dx * .55;
  // Each turn changes its heading while continuing to gain elevation.
  return `M${from.x} ${from.y}
    C${from.x + dx * .32} ${from.y},${bend + turn} ${from.y - rise * .16},${bend + turn} ${from.y - rise * .29}
    S${bend - turn} ${from.y - rise * .36},${bend - turn} ${from.y - rise * .51}
    S${to.x - dx * .36} ${from.y - rise * .81},${to.x} ${to.y}`;
}

function MountainTerrain({ points, start, width, height }) {
  const id = useId();
  const summit = points.at(-1) || { x: width * .75, y: 168 };
  const shoulders = [start, ...points].map(({ x, y }, index) => ({
    x: Math.max(0, x - 46),
    y: y - (index % 2 ? 64 : 48),
  }));
  const crest = { x: summit.x + 24, y: summit.y - 62 };
  const ridge = [...shoulders, crest, { x: width, y: crest.y + 72 }];
  const ridgePath = ridge.map(({ x, y }) => `${x} ${y}`).join(" L");
  const sky = `url(#${id}-sky)`;
  const slope = `url(#${id}-slope)`;
  const sun = `url(#${id}-sun)`;

  return <g className="sq-journey-terrain">
    <defs>
      <linearGradient id={`${id}-sky`} x2="0" y2="1">
        <stop stopColor="#152a40" />
        <stop offset=".58" stopColor="#3f6671" />
        <stop offset="1" stopColor="#9c947d" />
      </linearGradient>
      <linearGradient id={`${id}-slope`} x2=".18" y2="1">
        <stop stopColor="#526d65" />
        <stop offset=".48" stopColor="#294c48" />
        <stop offset="1" stopColor="#142f34" />
      </linearGradient>
      <radialGradient id={`${id}-sun`}>
        <stop stopColor="#ffe2aa" stopOpacity=".53" />
        <stop offset="1" stopColor="#ffc994" stopOpacity="0" />
      </radialGradient>
    </defs>
    <rect width={width} height={height} fill={sky} />
    <circle cx={width * .53} cy="91" r="107" fill={sun} />
    <circle cx={width * .53} cy="91" r="28" fill="#f4ce96" opacity=".95" />
    <svg width={width} height={height} viewBox="0 0 1000 414" preserveAspectRatio="none">
      <path fill="#abc2bc" opacity=".15" d="M0 117Q196 92 340 110T673 121Q811 109 1000 92V102Q846 120 681 127T330 121Q139 112 0 123Z" />
      <path fill="#537982" d="M0 263L96 173 125 181 247 95 311 163 355 177 400 220 507 181 577 138 620 165 684 148 716 175 816 110 876 173 919 183 1000 239V414H0Z" />
      <path fill="#b3c5bd" opacity=".54" d="M125 181L247 95 311 163 279 147 266 150 247 128 229 157 215 153 187 171ZM716 175L816 110 876 173 844 157 832 161 814 139 799 152 790 151 755 176Z" />
      <path fill="#355961" d="M0 311L121 213 203 252 286 208 327 239 389 260 513 197 559 208 582 204 659 244 705 248 808 206 904 262 1000 209V414H0Z" />
      <path fill="#a9c1ab" opacity=".19" d="M0 275Q160 249 335 274T691 261Q840 242 1000 254V265Q817 261 692 278T327 286Q132 264 0 286Z" />
    </svg>
    <path d={`M${ridgePath} V${height} H0Z`} fill={slope} stroke="#829180" strokeWidth="1.5" />
    {ridge.slice(1).map(({ x, y }, index) => {
      const from = ridge[index];
      const edge = x - from.x;
      return <g key={index}>
        <path d={`M${from.x} ${from.y} L${x} ${y} l${-edge * .63} 58 -${edge * .16} 52Z`} fill="#b1bca0" opacity=".13" />
        <path d={`M${x} ${y} l${-edge * .13} 49 -${edge * .52} 97 ${edge * .53} -53 ${edge * .62} -28Z`} fill="#163239" opacity=".38" />
      </g>;
    })}
    {/* Contour lines and silhouettes follow the same slope as the trail. */}
    <g fill="none" stroke="#c2c5a0" strokeOpacity=".16">
      {[32, 46, 72, 110, 156, 174].map(offset => <path key={offset}
        d={`M${ridge.map(({ x, y }) => `${x} ${y + offset}`).join(" L")}`} />)}
    </g>
    <g fill="#183638">
      {shoulders.map(({ x, y }, index) => <g key={index} transform={`translate(${x + 8} ${y + 31})`}>
        <path d="M0 4l7-15 7 15h-4l6 8H-2l6-8ZM17 9l5-12 5 12h-3l4 6H16l4-6ZM33-2l4-9 4 9h-2l4 6H32l4-6Z" />
      </g>)}
    </g>
    <path d={`M0 ${height - 13} Q${width * .15} ${height - 26} ${width * .34} ${height - 8} T${width * .73} ${height - 8} L${width} ${height - 19} V${height} H0Z`}
      fill="#132a30" />
  </g>;
}

export default function MountainTrail({ points, width, height }) {
  const start = { x: 14, y: points.length ? points[0].y + 40 : height - 33 };
  const active = points.findIndex(point => point.current && point.state !== "done");

  return <svg className="sq-journey-scene" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
    <MountainTerrain {...{ points, start, width, height }} />
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {points.map(({ item, state, ratio, x, y }, index) => {
        const isActive = index === active && state === "current";
        const trailState = isActive || state === "done" || state === "blocked" ? state : "planned";
        const path = approach(points[index - 1] || start, { x, y });
        return <g key={item.id} data-trail-state={trailState}>
          <path d={path} className="sq-journey-path-bed" vectorEffect="non-scaling-stroke" />
          <path d={path} className={`sq-journey-path-${trailState}`} vectorEffect="non-scaling-stroke" />
          {isActive && <path d={path} pathLength="1" className="sq-journey-path-glint" vectorEffect="non-scaling-stroke" />}
          {isActive && ratio > 0 && ratio < 1 && <path d={path} pathLength="1" className="sq-journey-path-done"
            strokeDasharray={`${ratio} 1`} vectorEffect="non-scaling-stroke" />}
        </g>;
      })}
    </g>
  </svg>;
}
