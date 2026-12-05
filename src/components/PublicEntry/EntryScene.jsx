import { Pause, Play } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useWorkspacePreference } from "../../hooks/useWorkspacePreference.js";
import lintyPoster from "../../work/linty-idle-poster.png";
import lintyAtlas from "./linty-idle.webp";
import idleTiming from "./linty-idle-timing.json";
import "./EntryScene.css";

const frameWidth = 384;
const frameHeight = 288;

function useSceneMotion(sceneRef) {
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let inView = !("IntersectionObserver" in window);

    function updateMotion() {
      setAnimating(inView && !document.hidden && !motion.matches);
    }

    const observer = inView ? null : new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      updateMotion();
    });

    observer?.observe(sceneRef.current);
    document.addEventListener("visibilitychange", updateMotion);
    motion.addEventListener("change", updateMotion);
    updateMotion();

    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", updateMotion);
      motion.removeEventListener("change", updateMotion);
    };
  }, [sceneRef]);

  return animating;
}

function Linty({ animating }) {
  const canvas = useRef(null);
  const atlas = useRef(null);
  const playhead = useRef(0);
  const [hasFrame, setHasFrame] = useState(false);

  useEffect(() => {
    if (!animating) return;

    const context = canvas.current.getContext("2d");
    if (!context || !("decode" in HTMLImageElement.prototype)) return;

    if (!atlas.current) {
      const image = new Image();
      image.src = lintyAtlas;
      atlas.current = image.decode().then(() => image);
    }

    let disposed = false;
    let timer;
    let started;
    const offset = playhead.current;

    atlas.current.then(image => {
      if (disposed) return;

      const { duration, frames } = idleTiming;
      started = performance.now();

      function drawFrame() {
        const elapsed = (offset + performance.now() - started) % duration;
        const nextFrame = frames.findIndex(([start]) => start > elapsed);
        const [, x, y] = nextFrame === -1 ? frames.at(-1) : frames[nextFrame - 1];
        context.clearRect(0, 0, frameWidth, frameHeight);
        context.drawImage(image, x, y, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);

        const nextExposure = nextFrame === -1 ? duration : frames[nextFrame][0];
        timer = window.setTimeout(drawFrame, nextExposure - elapsed);
      }

      drawFrame();
      setHasFrame(true);
    }).catch(() => {
      // The approved poster covers browsers that cannot decode the animation.
    });

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      if (started !== undefined) {
        playhead.current = (offset + performance.now() - started) % idleTiming.duration;
      }
    };
  }, [animating]);

  return (
    <div className="sq-entry-linty" role="img" aria-label="Linty, Squash’s orange caterpillar mascot">
      <img src={lintyPoster} width={frameWidth} height={frameHeight} alt="" hidden={hasFrame} />
      <canvas ref={canvas} width={frameWidth} height={frameHeight} hidden={!hasFrame} aria-hidden="true" />
    </div>
  );
}

export default function EntryScene() {
  const scene = useRef(null);
  const canAnimate = useSceneMotion(scene);
  const [paused, setPaused] = useWorkspacePreference("paused", false, "public-motion");
  const animating = canAnimate && !paused;
  const id = useId();

  return (
    <div className="sq-entry-scene" data-motion={animating ? "on" : "off"} ref={scene}>
      <svg className="sq-entry-orbits" viewBox="0 0 720 620" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id={`${id}-disc`} cx="56%" cy="57%" r="55%">
            <stop stopColor="#ffcd82" stopOpacity=".48" />
            <stop offset=".64" stopColor="#f5843e" stopOpacity=".48" />
            <stop offset=".91" stopColor="#a5350a" stopOpacity=".66" />
            <stop offset="1" stopColor="#f57c39" stopOpacity=".34" />
          </radialGradient>
          <linearGradient id={`${id}-rim`} x1="10%" x2="88%" y1="10%" y2="90%">
            <stop stopColor="#ef9765" stopOpacity=".28" />
            <stop offset=".67" stopColor="#ff974c" />
            <stop offset="1" stopColor="#ffd19a" />
          </linearGradient>
          <linearGradient id={`${id}-grid`} x1="0" x2="0" y1="0" y2="100%">
            <stop stopColor="#a35330" stopOpacity=".48" />
            <stop offset="1" stopColor="#a35330" stopOpacity="0" />
          </linearGradient>
          <pattern id={`${id}-dots`} width="7" height="7" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r=".8" fill="#ffd098" opacity=".22" />
          </pattern>
          <clipPath id={`${id}-core`}><circle cx="360" cy="304" r="166" /></clipPath>
        </defs>

        <g fill="none" stroke={`url(#${id}-grid)`}>
          <path d="M134 457h452M95 482h530M56 509h608M16 540h688M0 577h720M0 618h720" />
          <path d="M145 457-45 620M204 457 67 620M256 457l-85 163M308 457l-42 163M360 457v163m52-163 42 163m10-163 85 163m-33-163 137 163m-78-163 190 163" />
        </g>

        <g fill="none" stroke="#ff9a61">
          <path d="M360 44v520M91 304h538" opacity=".26" strokeDasharray="2 6" />
          <circle cx="360" cy="304" r="248" opacity=".22" strokeDasharray="1 7" />
          <circle cx="360" cy="304" r="234" opacity=".28" />
          <circle cx="360" cy="304" r="213" opacity=".36" />
          <circle cx="360" cy="304" r="194" opacity=".23" />
          <ellipse cx="360" cy="304" rx="302" ry="105" transform="rotate(-25 360 304)" opacity=".37" />
          <ellipse cx="360" cy="304" rx="286" ry="87" transform="rotate(24 360 304)" opacity=".2" />
          <path d="M349 70h22m-11-11v22M349 538h22m-11-11v22M115 304h22m-11-11v22M583 304h22m-11-11v22" opacity=".58" />
        </g>

        <circle cx="360" cy="304" r="166" fill={`url(#${id}-disc)`} stroke={`url(#${id}-rim)`} strokeWidth="2" />
        <g clipPath={`url(#${id}-core)`}>
          <rect x="194" y="138" width="332" height="332" fill={`url(#${id}-dots)`} />
          <g fill="none" stroke="#ffd4a8" opacity=".32">
            <circle cx="360" cy="304" r="151" />
            <ellipse cx="360" cy="304" rx="111" ry="166" />
            <ellipse cx="360" cy="304" rx="58" ry="166" />
            <ellipse cx="360" cy="304" rx="166" ry="86" />
            <ellipse cx="360" cy="304" rx="166" ry="134" />
            <path d="M194 304h332m-166-166v332" />
          </g>
        </g>

        <g className="sq-entry-orbits-rotor" fill="none" stroke="#ffb07b" strokeLinecap="round">
          <circle cx="360" cy="304" r="213" strokeDasharray="148 1190" strokeWidth="2" />
          <circle cx="360" cy="304" r="234" strokeDasharray="4 44 24 1399" transform="rotate(188 360 304)" />
          <circle cx="147" cy="304" r="4" fill="#ffd5a2" />
        </g>

        <g fill="none" stroke="#ffcc9c" strokeLinecap="round">
          <path d="M516 172h47l27-27h29M187 427h-39l-24 24h-23" opacity=".63" />
          <rect x="619" y="141" width="8" height="8" transform="rotate(45 623 145)" />
          <rect x="94" y="447" width="8" height="8" transform="rotate(45 98 451)" />
          <path d="M546 83v20m-10-10h20M152 128v20m-10-10h20M568 465v20m-10-10h20" opacity=".7" />
        </g>
        <g className="sq-entry-orbits-sparks" fill="#ffd2a0">
          <circle cx="574" cy="193" r="3.5" />
          <circle cx="182" cy="179" r="2" />
          <circle cx="222" cy="500" r="3" />
          <circle cx="534" cy="427" r="2.5" />
          <circle cx="304" cy="78" r="2.5" />
          <circle cx="418" cy="524" r="2" />
        </g>
      </svg>
      <Linty animating={animating} />
      <button className="sq-entry-motion-control" type="button" onClick={() => setPaused(value => !value)}>
        {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
        {paused ? "Resume motion" : "Pause motion"}
      </button>
    </div>
  );
}
