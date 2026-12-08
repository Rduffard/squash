import React, { useLayoutEffect, useRef, useState } from "react";
import { Select } from "./WorkEditor.jsx";
import { TicketCard } from "./WorkTickets.jsx";
import { priorities, statuses } from "./workModel.js";

const qaHandoffLanes = { review: "Ready for QA", in_qa: "In QA" };

export default function Kanban({ visible, items, people, edit, change, create, canEdit, canAssign, busy, allowDrop, selectedId, filtered, qa = false, publicPreview = false }) {
  const [dragging, setDragItem] = useState(null);
  const [over, setOver] = useState(null);
  const [mobileLane, setMobileLane] = useState("");
  const board = useRef(null);
  const autoScroll = useRef(null);
  const frame = useRef(0);
  const handoffsOnly = qa && publicPreview && !Array.from(items.values()).some(item =>
    item.type !== "bug" && item.discipline === "qa");
  const lanes = qa ? (handoffsOnly ? qaHandoffLanes : { ...statuses, ...qaHandoffLanes }) : { ...statuses, ...(visible.some(item => item.status === "in_qa") && { in_qa: qaHandoffLanes.in_qa }) };
  const rank = Object.keys(priorities);

  useLayoutEffect(() => {
    const element = board.current;
    const viewport = window.visualViewport;
    function fit() {
      const top = element.getBoundingClientRect().top + window.scrollY;
      const available = (viewport?.height || window.innerHeight) - top - 16;
      const height = Math.max(260, Math.floor(available)) + "px";
      if (element.style.getPropertyValue("--wm-board-height") !== height) {
        element.style.setProperty("--wm-board-height", height);
      }
    }
    const observer = new ResizeObserver(fit);
    observer.observe(element.parentElement);
    window.addEventListener("resize", fit);
    viewport?.addEventListener("resize", fit);
    fit();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      viewport?.removeEventListener("resize", fit);
      cancelAnimationFrame(frame.current);
    };
  }, []);

  function stopScroll() {
    autoScroll.current = null;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }

  function scrollNearEdge(body, x, y) {
    const { top, bottom, height } = body.getBoundingClientRect();
    const threshold = Math.min(48, height / 3);
    const step = y < top + threshold ? -1 : y > bottom - threshold ? 1 : 0;
    const { left, right } = board.current.getBoundingClientRect();
    const horizontal = x > right - 35 ? 1 : x > 0 && x < left + 35 ? -1 : 0;
    if ((!step || body.scrollHeight <= body.clientHeight) && (!horizontal || board.current.scrollWidth <= board.current.clientWidth)) {
      stopScroll();
      return;
    }
    autoScroll.current = { body, step, horizontal };
    if (frame.current) return;
    function advance() {
      const target = autoScroll.current;
      if (!target) return;
      const before = target.body.scrollTop;
      target.body.scrollTop += target.step * 10;
      const previousLeft = board.current.scrollLeft;
      board.current.scrollLeft += target.horizontal * 8;
      if (target.body.scrollTop === before && board.current.scrollLeft === previousLeft) {
        stopScroll();
        return;
      }
      frame.current = requestAnimationFrame(advance);
    }
    frame.current = requestAnimationFrame(advance);
  }
  function setDragging(id) {
    setDragItem(id);
    if (!id) {
      setOver(null);
      stopScroll();
    }
  }
  return <>
    <label className="wm-mobile-lane">Board column
      <Select options={lanes} placeholder="All columns" value={mobileLane}
        onChange={event => setMobileLane(event.target.value)} />
    </label>
    <div className={qa ? "wm-board wm-board--qa" : "wm-board"} ref={board} role="region" tabIndex={0}
      data-handoffs-only={handoffsOnly || undefined} aria-label="Kanban board">
      {Object.entries(lanes).map(([status, name]) => {
        const lane = visible.filter(item => (item.complete ? "done" : item.status) === status)
          .sort((a, b) => rank.indexOf(b.priority) - rank.indexOf(a.priority) || a.number - b.number);
        return <section key={status} data-status={status} data-mobile-hidden={Boolean(mobileLane && mobileLane !== status)}
          className={"wm-lane" + (over === status ? " wm-lane--hover" : "")}
          onDragOver={event => {
            if (!dragging || !allowDrop) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setOver(status);
            scrollNearEdge(event.currentTarget.querySelector(".wm-lane-body"), event.clientX, event.clientY);
          }} onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
              setOver(null);
              stopScroll();
            }
          }} onDrop={event => {
            if (!dragging || !allowDrop) return;
            event.preventDefault();
            const item = items.get(event.dataTransfer.getData("application/x-squash-item"));
            if (item && item.type !== "bug" && canEdit(item) && status !== "in_qa" && item.status !== status) change(item, { status });
            setDragging(null);
          }}>
          <header className="wm-lane-head">
            <h3><i aria-hidden="true" />{name}<span title={!publicPreview && status === "done" ? lane.filter(item => item.complete).length + " verified complete" : undefined}>{lane.length}</span></h3>
            {create && status !== "in_qa" && <button type="button" aria-label={"Add item to " + name} onClick={() => create({ status })}>+</button>}
          </header>
          <div className="wm-lane-body" role="region" aria-label={name + " tickets"} tabIndex={0}>
            {lane.map(item => <TicketCard key={item.id} {...{ item, people, items, edit, change, canAssign, busy, setDragging, publicPreview }} canEdit={canEdit?.(item)} selected={item.id === selectedId} />)}
            {!lane.length && <p className="wm-lane-empty">{filtered ? "No matching tickets" : "No tickets yet"}</p>}
          </div>
        </section>;
      })}
    </div>
  </>;
}
