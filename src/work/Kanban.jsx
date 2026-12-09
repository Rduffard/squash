import React, { useLayoutEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import { boardColumnOrder, moveColumn } from "./kanbanOrder.js";
import { useWorkspacePreference } from "../hooks/useWorkspacePreference.js";
import { Select } from "./WorkEditor.jsx";
import { TicketCard } from "./WorkTickets.jsx";
import { priorities, statuses } from "./workModel.js";

const minWidth = 172;
const maxWidth = 520;

const qaHandoffLanes = { review: "Ready for QA", in_qa: "In QA" };
const columnDragType = "application/x-squash-column";

export default function Kanban({ visible, items, people, edit, change, create, canEdit, canAssign, busy, allowDrop, selectedId, filtered, qa = false, publicPreview = false }) {
  const [dragging, setDragItem] = useState(null);
  const [over, setOver] = useState(null);
  const [mobileLane, setMobileLane] = useState("");
  const [columnDrop, setColumnDrop] = useState(null);
  const draggedColumn = useRef(null);
  const scope = publicPreview ? "public-board" : "work-board";
  const [preferences, setPreferences] = useWorkspacePreference(qa ? "qa" : "engineering", {}, scope);
  const board = useRef(null);
  const autoScroll = useRef(null);
  const frame = useRef(0);
  const handoffsOnly = qa && publicPreview && !Array.from(items.values()).some(item =>
    item.type !== "bug" && item.discipline === "qa");
  const lanes = qa ? (handoffsOnly ? qaHandoffLanes : { ...statuses, ...qaHandoffLanes }) : { ...statuses, ...(visible.some(item => item.status === "in_qa") && { in_qa: qaHandoffLanes.in_qa }) };
  const rank = Object.keys(priorities);
  const order = boardColumnOrder(preferences);
  const columns = order.filter(status => Object.hasOwn(lanes, status));
  const preferredColumns = columns.filter(status => !preferences.settings?.[status]?.hidden);
  const shown = preferredColumns.length ? preferredColumns : columns.slice(0, 1);
  const selectedLane = shown.includes(mobileLane) ? mobileLane : "";

  function configure(status, patch) {
    setPreferences(previous => ({
      ...previous,
      settings: { ...previous.settings, [status]: { ...previous.settings?.[status], ...patch } },
    }));
  }

  function reorder(status, target, after) {
    setPreferences(previous => ({
      ...previous, order: moveColumn(boardColumnOrder(previous), status, target, after), orderVersion: 1,
    }));
  }

  function startColumnDrag(event, status) {
    draggedColumn.current = status;
    event.dataTransfer.setData(columnDragType, status);
    event.dataTransfer.effectAllowed = "move";
  }

  function finishColumnDrag() {
    draggedColumn.current = null;
    setColumnDrop(null);
    stopScroll();
  }

  function columnSide(event) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    return event.clientX < left + width / 2 ? "before" : "after";
  }

  function scrollBoard(direction) {
    board.current.scrollBy({ left: direction * board.current.clientWidth * 0.75 });
  }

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
    const bounds = body?.getBoundingClientRect();
    const threshold = bounds ? Math.min(48, bounds.height / 3) : 0;
    const step = bounds && y < bounds.top + threshold ? -1 : bounds && y > bounds.bottom - threshold ? 1 : 0;
    const { left, right } = board.current.getBoundingClientRect();
    const horizontal = x > right - 35 ? 1 : x > 0 && x < left + 35 ? -1 : 0;
    if ((!step || !body || body.scrollHeight <= body.clientHeight) && (!horizontal || board.current.scrollWidth <= board.current.clientWidth)) {
      stopScroll();
      return;
    }
    autoScroll.current = { body, step, horizontal };
    if (frame.current) return;
    function advance() {
      const target = autoScroll.current;
      if (!target) return;
      const before = target.body?.scrollTop;
      if (target.body) target.body.scrollTop += target.step * 10;
      const previousLeft = board.current.scrollLeft;
      board.current.scrollLeft += target.horizontal * 8;
      if (target.body?.scrollTop === before && board.current.scrollLeft === previousLeft) {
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
    <div className="wm-board-controls">
      <details className="wm-column-controls">
        <summary>Columns</summary>
        <div>
          {columns.map((status, index) => {
            const { collapsed, width } = preferences.settings?.[status] || {};
            const shownColumn = shown.includes(status);
            const name = lanes[status];
            return <fieldset key={status}>
              <legend>{name}</legend>
              <label><input type="checkbox" checked={shownColumn} disabled={shownColumn && shown.length === 1}
                onChange={event => configure(status, { hidden: !event.target.checked })} /> Show</label>
              <label><input type="checkbox" checked={Boolean(collapsed)}
                onChange={event => configure(status, { collapsed: event.target.checked })} /> Collapse</label>
              <label>Width <input type="range" min={minWidth} max={maxWidth} step={2} value={width ?? minWidth}
                aria-label={name + " width"} onChange={event => configure(status, { width: event.target.valueAsNumber })} /></label>
              <button type="button" aria-label={"Move " + name + " left"} disabled={index === 0}
                onClick={() => reorder(status, columns[index - 1])}>&larr;</button>
              <button type="button" aria-label={"Move " + name + " right"} disabled={index === columns.length - 1}
                onClick={() => reorder(status, columns[index + 1], true)}>&rarr;</button>
            </fieldset>;
          })}
          <button type="button" onClick={() => setPreferences({})}>Reset columns</button>
        </div>
      </details>
      <button type="button" aria-label="Scroll board left" onClick={() => scrollBoard(-1)}>&larr;</button>
      <button type="button" aria-label="Scroll board right" onClick={() => scrollBoard(1)}>&rarr;</button>
    </div>
    <label className="wm-mobile-lane">Board column
      <Select options={Object.fromEntries(shown.map(status => [status, lanes[status]]))} placeholder="All columns" value={selectedLane}
        onChange={event => setMobileLane(event.target.value)} />
    </label>
    <div className={qa ? "wm-board wm-board--qa" : "wm-board"} ref={board} role="region" tabIndex={0}
      data-handoffs-only={handoffsOnly || undefined} aria-label="Kanban board" onKeyDown={event => {
        if (event.target !== event.currentTarget || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        scrollBoard(event.key === "ArrowLeft" ? -1 : 1);
      }}>
      {columns.map(status => {
        const name = lanes[status];
        const { collapsed, width } = preferences.settings?.[status] || {};
        const lane = visible.filter(item => (item.complete ? "done" : item.status) === status)
          .sort((a, b) => rank.indexOf(b.priority) - rank.indexOf(a.priority) || a.number - b.number);
        return <section key={status} data-status={status} data-column-drop={columnDrop?.status === status ? columnDrop.side : undefined}
          hidden={!shown.includes(status)} data-collapsed={Boolean(collapsed)} data-resized={Boolean(width)}
          style={width ? { "--wm-column-width": width + "px" } : undefined}
          data-mobile-hidden={Boolean(selectedLane && selectedLane !== status)}
          className={"wm-lane" + (over === status ? " wm-lane--hover" : "")}
          onDragOver={event => {
            if (draggedColumn.current && event.dataTransfer.types.includes(columnDragType)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              const side = columnSide(event);
              setColumnDrop(draggedColumn.current === status ? null : { status, side });
              scrollNearEdge(null, event.clientX, event.clientY);
              return;
            }
            if (!dragging || !allowDrop) return;
            if (status !== "in_qa") event.preventDefault();
            event.dataTransfer.dropEffect = status === "in_qa" ? "none" : "move";
            setOver(status === "in_qa" ? null : status);
            scrollNearEdge(collapsed ? null : event.currentTarget.querySelector(".wm-lane-body"), event.clientX, event.clientY);
          }} onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
              setOver(null);
              setColumnDrop(null);
              stopScroll();
            }
          }} onDrop={event => {
            if (draggedColumn.current && event.dataTransfer.types.includes(columnDragType)) {
              event.preventDefault();
              const source = event.dataTransfer.getData(columnDragType);
              if (source === draggedColumn.current && source !== status) reorder(source, status, columnSide(event) === "after");
              finishColumnDrag();
              return;
            }
            if (!dragging || !allowDrop) return;
            event.preventDefault();
            const item = items.get(event.dataTransfer.getData("application/x-squash-item"));
            if (item && item.type !== "bug" && canEdit(item) && status !== "in_qa" && item.status !== status) change(item, { status });
            setDragging(null);
          }}>
          <header className="wm-lane-head">
            {!publicPreview && <span className="wm-column-grip" draggable aria-hidden="true" title={"Drag " + name + " column"}
              onDragStart={event => startColumnDrag(event, status)} onDragEnd={finishColumnDrag}><GripVertical size={15} /></span>}
            <h3><i aria-hidden="true" />{name}<span title={!publicPreview && status === "done" ? lane.filter(item => item.complete).length + " verified complete" : undefined}>{lane.length}</span></h3>
            <button type="button" aria-expanded={!collapsed}
              aria-label={(collapsed ? "Expand " : "Collapse ") + name}
              onClick={() => configure(status, { collapsed: !collapsed })}>{collapsed ? "+" : "-"}</button>
            {!collapsed && create && status !== "in_qa" && <button type="button" aria-label={"Add item to " + name} onClick={() => create({ status })}>+</button>}
          </header>
          <div className="wm-lane-body" hidden={collapsed} role="region" aria-label={name + " tickets"} tabIndex={0}>
            {lane.map(item => <TicketCard key={item.id} {...{ item, people, items, edit, change, canAssign, busy, setDragging, publicPreview }} canEdit={canEdit?.(item)} selected={item.id === selectedId} />)}
            {!lane.length && <p className="wm-lane-empty">{filtered ? "No matching tickets" : "No tickets yet"}</p>}
          </div>
        </section>;
      })}
    </div>
  </>;
}
