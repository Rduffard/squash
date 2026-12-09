import React, { useId } from "react";
import panorama from "../assets/project-journey-landscape.webp";

// The foreground continues the heather, scree and forest tones from the panorama.
// The facets are fixed artwork in the same coordinates as the hiking shelf.
const hillside = "M0 234L6 218 11 216 16 183 20 176 25 163 30 169 35 163 40 147 45 101 49 64 54 71 58 82 61 96 65 90 70 99 75 108 79 109 83 122 88 143 92 166 100 159V510H0Z";
const facets = [
  ["#355451", "M0 234L11 216 16 183 20 176 18 193 25 202 17 231 9 237Z"],
  ["#5f7161", "M20 176L25 163 30 169 35 163 31 177 23 183 18 193Z"],
  ["#4e6560", "M35 163L45 126 49 106 54 110 52 130 45 143 41 160Z"],
  ["#7b8066", "M40 147L45 126 49 106 48 125 45 133 43 147Z"],
  ["#687969", "M52 130L54 110 58 122 61 115 65 120 62 135 56 141Z"],
  ["#47635e", "M61 115L65 120 70 109 75 117 72 132 67 140 61 136Z"],
  ["#6c7b66", "M70 109L75 117 79 115 83 122 81 132 76 131Z"],
  ["#3a5a55", "M83 122L88 143 92 166 100 159 100 197 94 194 89 174 85 170Z"],
  ["#687765", "M25 202L34 191 40 193 45 185 49 188 45 200 38 205 30 218Z"],
  ["#3b5955", "M49 188L57 169 62 170 70 154 73 162 69 179 61 196 53 200Z"],
  ["#637362", "M71 180L79 157 85 165 89 174 94 178 89 190 85 184 79 189Z"],
  ["#2b4947", "M0 271L9 251 20 249 23 255 17 275 7 285 0 302Z"],
  ["#58705d", "M18 261L26 242 32 243 40 236 47 238 41 250 34 252 30 264Z"],
  ["#365551", "M47 238L57 216 65 216 69 207 78 207 72 228 63 234 55 248Z"],
  ["#263f43", "M75 242L82 221 90 226 95 215 100 216 100 272 93 265 87 276 81 264Z"],
  ["#334c49", "M0 335L8 302 16 304 22 292 35 290 28 315 18 318 13 338 6 343Z"],
  ["#4f6355", "M18 318L28 315 35 290 44 286 48 274 56 278 56 294 47 309 34 316 29 329Z"],
  ["#34514e", "M54 318L63 303 70 302 77 280 91 277 87 299 80 315 72 317 65 329Z"],
  ["#33484a", "M0 401L9 379 18 375 23 367 35 365 32 384 20 399 9 411 0 429Z"],
  ["#40594d", "M33 379L42 361 51 360 57 349 65 352 62 367 52 381 44 382 37 393Z"],
  ["#293f42", "M61 402L73 366 81 364 89 349 97 350 100 342 100 393 88 411 74 414Z"],
];

export default function MountainLandscape({ terrain, states, width }) {
  const id = useId();
  const { height, ridges, shift, stretch } = terrain;
  const edgeId = index => id + "-trail-" + index;
  const photoHeight = Math.max(230, width / 2.8);
  const hillsideOffset = Math.max(0, shift);
  const upperReaches = hillsideOffset > 180 ? Math.ceil(hillsideOffset / 300) : 0;
  const foothills = Array.from({ length: upperReaches + 1 }, (_, index) =>
    upperReaches ? hillsideOffset * index / upperReaches : hillsideOffset);
  const mistHeight = upperReaches ? (hillsideOffset / upperReaches + 120) * stretch : 0;
  const paint = name => "url(#" + id + "-" + name + ")";

  return <svg className="sq-journey-scene" viewBox={[0, 0, width, height].join(" ")} aria-hidden="true">
    <defs>
      <linearGradient id={id + "-valley"} x2="0" y2="1">
        <stop stopColor="#698786" />
        <stop offset=".46" stopColor="#44635d" />
        <stop offset="1" stopColor="#162d33" />
      </linearGradient>
      <linearGradient id={id + "-photo-fade"} x2="0" y2="1">
        <stop offset=".84" stopColor="white" />
        <stop offset="1" stopColor="white" stopOpacity="0" />
      </linearGradient>
      <mask id={id + "-photo-mask"} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={photoHeight}>
        <rect width={width} height={photoHeight} fill={paint("photo-fade")} />
      </mask>
      <linearGradient id={id + "-ground"} x2=".78" y2="1">
        <stop stopColor="#687c6d" />
        <stop offset=".4" stopColor="#42615a" />
        <stop offset="1" stopColor="#203738" />
      </linearGradient>
      {upperReaches > 0 && <>
        <linearGradient id={id + "-mist-fade"} x2="0" y2="1">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".3" stopColor="white" />
          <stop offset=".72" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <mask id={id + "-mist-mask"} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={mistHeight}>
          <rect width={width} height={mistHeight} fill={paint("mist-fade")} />
        </mask>
        <g id={id + "-mist"} opacity=".31" mask={paint("mist-mask")}>
          <svg width={width} height={mistHeight} viewBox="0 13 100 20" preserveAspectRatio="xMidYMid slice" overflow="hidden">
            <image href={panorama} width="100" height={100 / 3} />
          </svg>
        </g>
      </>}
      <g id={id + "-hillside"}>
        <path d={hillside} fill={paint("ground")} opacity=".68" />
        {facets.map(([fill, d]) => <path key={d} d={d} fill={fill} opacity=".37" />)}
      </g>
      {ridges.map(({ edge }, index) => <path key={index} id={edgeId(index)} d={edge} pathLength="1" />)}
    </defs>

    <g className="sq-journey-terrain">
      <rect width={width} height={height} fill={paint("valley")} />
      <image href={panorama} width={width} height={photoHeight} preserveAspectRatio="xMidYMin slice" mask={paint("photo-mask")} />
      {foothills.map((offset, index) => {
        const reflected = index < foothills.length - 1 && index % 2 === 1;
        return <g key={offset} transform={`translate(${reflected ? width : 0} ${offset * stretch}) scale(${reflected ? -1 : 1} 1)`}>
          <use href={"#" + id + "-hillside"} transform={`scale(${width / 100} ${stretch})`} />
          {index < foothills.length - 1 && <use href={"#" + id + "-mist"} />}
        </g>;
      })}
      {ridges.slice(0, states.length).map(({ bench, face }, index) => <g key={index}>
        <path className="sq-journey-face" d={face} fill="#142f32" opacity=".20" />
        <path className="sq-journey-face" d={bench} fill="#cad3ae" opacity=".24" />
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
