import React, { createElement, useId } from "react";
import { ChevronDown, ChevronRight, Folder, Settings2, ChartNoAxesColumnIncreasing } from "lucide-react";
import { explorerGroups } from "./workspaceViews.js";
import { useWorkspacePreference } from "../hooks/useWorkspacePreference.js";

export default function ProjectExplorer({ view, setView, canManage, openSettings, onNavigate }) {
  const id = useId();
  const [closed, setClosed] = useWorkspacePreference("folders", {});
  function go(key) {
    setView(key);
    onNavigate();
  }
  return <nav aria-label="Project navigation" className="sq-project-nav">
    {explorerGroups.map(([group, links], index) => {
      const open = !closed[group];
      const Caret = open ? ChevronDown : ChevronRight;
      return <div className="sq-folder" role="group" aria-label={group} key={group}>
        <button type="button" className="sq-folder-toggle" aria-expanded={open} aria-controls={id + index}
          data-current={!open && links.some(([key]) => view === key)}
          onClick={() => setClosed(previous => ({ ...previous, [group]: open }))}>
          <Caret size={13} aria-hidden="true" /><Folder size={15} aria-hidden="true" />{group}
        </button>
        <div className="sq-folder-links" id={id + index} hidden={!open}>
          {links.map(([key, label, Icon]) =>
            <button key={key} className="sq-nav-link" type="button" aria-current={view === key ? "page" : undefined}
              onClick={() => go(key)}>{createElement(Icon, { size: 15, "aria-hidden": true })}<span>{label}</span></button>)}
        </div>
      </div>;
    })}
    <div className="sq-project-nav-end">
      <button className="sq-nav-link" type="button" aria-current={view === "reports" ? "page" : undefined}
        onClick={() => go("reports")}><ChartNoAxesColumnIncreasing size={16} aria-hidden="true" />Reports</button>
      {canManage && <button className="sq-nav-link" type="button"
        onClick={() => { openSettings(); onNavigate(); }}><Settings2 size={16} aria-hidden="true" />Project settings</button>}
    </div>
  </nav>;
}
