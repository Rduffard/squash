import React, { useId } from "react";
import { mountainFaces, position, shoulder } from "./mountainGeometry.js";

export default function MountainTrail({ points, base, width, height }) {
  const id = useId();
  const summit = points.at(-1);
  const active = points.findIndex(point => point.state === "current");
  const segments = mountainFaces(points, base, width, height)
    .map((segment, index) => ({ ...segment, ref: `#${id}-approach-${index}` }));
  const peak = summit && { x: width * .55, y: summit.y - 54 };
  const sky = `url(#${id}-sky)`;
  const moon = `url(#${id}-moon)`;
  const facet = side => `url(#${id}-${side})`;
  const moonX = width * .30;

  return <svg className="sq-journey-scene" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
    <defs>
      <linearGradient id={`${id}-sky`} x2="0" y2="1">
        <stop stopColor="#0c2438" />
        <stop offset=".58" stopColor="#21464f" />
        <stop offset="1" stopColor="#57736a" />
      </linearGradient>
      <radialGradient id={`${id}-moon`}>
        <stop stopColor="#f7c890" stopOpacity=".37" />
        <stop offset="1" stopColor="#e9a978" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-left`} x2=".85" y2=".75">
        <stop stopColor="#63847b" />
        <stop offset=".4" stopColor="#3d6b68" />
        <stop offset="1" stopColor="#143a48" />
      </linearGradient>
      <linearGradient id={`${id}-right`} x2=".75" y2="1">
        <stop stopColor="#294f60" />
        <stop offset=".55" stopColor="#203f4e" />
        <stop offset="1" stopColor="#132f3f" />
      </linearGradient>
      <pattern id={`${id}-grain`} width="11" height="13" patternUnits="userSpaceOnUse">
        <path d="M2 2h1 M8 9h1" stroke="#dcf5d7" opacity=".19" />
      </pattern>
      {segments.map(({ ref, curve }) => <path key={ref} id={ref.slice(1)} d={curve} pathLength="1" />)}
    </defs>

    <g className="sq-journey-terrain">
      <rect width={width} height={height} fill={sky} />
      <circle cx={moonX} cy="104" r="126" fill={moon} />
      <circle cx={moonX} cy="104" r={width < 560 ? 24 : 34} fill="#f2c98e" />
      <path d={`M0 ${height * .34} Q${width * .32} ${height * .31} ${width * .55} ${height * .35} T${width} ${height * .34}
        M0 ${height * .38} Q${width * .28} ${height * .35} ${width * .55} ${height * .39} T${width} ${height * .38}`}
        fill="none" stroke="#abc7b7" strokeOpacity=".2" />
      {peak && <>
        <path d={`M${position(shoulder(width, base.y, height, false))} L${position(base)} L${position(shoulder(width, base.y, height, true))} L${width} ${height} H0 Z`} fill="#143842" />
        {segments.map(({ ref, left, right }, index) => <g key={ref}>
          <path className="sq-journey-face" d={left} fill={facet("left")} />
          <path className="sq-journey-face" d={right} fill={facet("right")} />
          <path d={`${left} ${right}`} fill={`url(#${id}-grain)`} opacity={index % 2 ? ".7" : ".45"} />
        </g>)}
        <path d={`M${position(peak)} L${position(summit)} L${position(shoulder(width, summit.y, height, false))} Z`} fill="#d3d9bb" />
        <path d={`M${position(peak)} L${position(shoulder(width, summit.y, height, true))} L${position(summit)} Z`} fill="#809e97" />
      </>}
      <path d={`M0 ${height - 18} Q${width * .31} ${height - 46} ${width * .55} ${height - 13} T${width} ${height - 11} V${height} H0 Z`} fill="#102b35" />
    </g>

    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {segments.map(({ ref, item, state, ratio }, index) => {
        return <g key={item.id} data-trail-state={state}>
          <use href={ref} className="sq-journey-contour" />
          <use href={ref} className={`sq-journey-route sq-journey-path-${state}`} />
          {state !== "done" && ratio > 0 && <use href={ref} className="sq-journey-verified"
            strokeDasharray={`${ratio} 1`} />}
          {index === active && <use href={ref} className="sq-journey-path-glint" />}
        </g>;
      })}
    </g>
  </svg>;
}
