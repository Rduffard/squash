import React, { useId } from "react";

const rock = [
  ["#789e9a", "#5d8187", "#315764", "#264a59"],
  ["#507880", "#88aaa9", "#254452", "#3e6273"],
  ["#aec4b7", "#67928e", "#3f6675", "#244451"],
  ["#6d8c98", "#4c727f", "#203953", "#365369"],
];

export default function MountainLandscape({ terrain, states, width }) {
  const id = useId();
  const { height, ridges, foot, ranges } = terrain;
  const edgeId = index => id + "-ridge-" + index;

  return <svg className="sq-journey-scene" viewBox={[0, 0, width, height].join(" ")} aria-hidden="true">
    <defs>
      <linearGradient id={id + "-air"} x1="0" x2=".65" y1="0" y2="1">
        <stop stopColor="#426174" />
        <stop offset=".5" stopColor="#8daead" />
        <stop offset="1" stopColor="#a2b6a6" />
      </linearGradient>
      <linearGradient id={id + "-haze"} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="#9fb9b6" stopOpacity=".03" />
        <stop offset="1" stopColor="#b7cfbc" stopOpacity=".51" />
      </linearGradient>
      <linearGradient id={id + "-foothill"} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="#365962" />
        <stop offset="1" stopColor="#1b3945" />
      </linearGradient>
      {ridges.map(({ edge }, index) => <path key={index} id={edgeId(index)} d={edge} pathLength="1" />)}
    </defs>

    <g className="sq-journey-terrain">
      <rect width={width} height={height} fill={"url(#" + id + "-air)"} />
      {[...ranges].reverse().map(({ mass, light, scree }, index) => <g key={index}>
        <path d={mass} fill={index % 2 ? "#80a5a8" : "#678d9b"} />
        <path d={light} fill="#d9e2cb" opacity=".47" />
        <path d={scree} fill="#d4e2d9" opacity=".38" />
        <path d={mass} fill={"url(#" + id + "-haze)"} />
      </g>)}
      <path d={foot} fill={"url(#" + id + "-foothill)"} />
      {ridges.map(({ walls, stone }, index) => <g key={index}>
        {walls.flat().map((face, side) => <path key={side} className="sq-journey-face" d={face} fill={rock[stone][side]} stroke={rock[stone][side]} strokeWidth=".5" />)}
      </g>)}
    </g>

    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {ridges.map((_, index) => {
        const state = states[index];
        const href = "#" + edgeId(index);
        return <g key={href} data-trail-state={state}>
          {state ? <>
            <use href={href} className="sq-journey-contour" />
            <use href={href} className={"sq-journey-route sq-journey-path-" + state} />
            {state === "current" && <use href={href} className="sq-journey-path-glint" />}
          </> : <use href={href} className="sq-journey-continuation" />}
        </g>;
      })}
    </g>
  </svg>;
}
