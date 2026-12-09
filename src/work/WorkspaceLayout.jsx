import React, { useId, useLayoutEffect, useRef, useState } from "react";
import { Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useWorkspacePreference } from "../hooks/useWorkspacePreference.js";
import "./workspaceLayout.css";

const widthLimits = { min: 190, max: 358 };
const mobile = "(max-width: 800px)";

function clampWidth(width) {
  return Math.max(widthLimits.min, Math.min(widthLimits.max, width));
}

export default function WorkspaceLayout({ children, navigation, accountControls, mainLabel, preferenceScope, workspaceLabel = "Squash" }) {
  const [width, setWidth] = useWorkspacePreference("width", 234, preferenceScope);
  const [collapsed, setCollapsed] = useWorkspacePreference("collapsed", false, preferenceScope);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const resizeStart = useRef(null);
  const mobileTrigger = useRef(null);
  const closeTrigger = useRef(null);
  const desktopExpand = useRef(null);
  const desktopCollapse = useRef(null);
  const sidebarId = useId();
  const wasMobileOpen = useRef(false);

  function closeMobile() {
    setMobileOpen(false);
  }

  function toggleDesktop() {
    setCollapsed(!collapsed);
    requestAnimationFrame(() => (collapsed ? desktopCollapse : desktopExpand).current?.focus({ preventScroll: true }));
  }

  useLayoutEffect(() => {
    if (!mobileOpen) {
      if (wasMobileOpen.current) mobileTrigger.current?.focus({ preventScroll: true });
      wasMobileOpen.current = false;
      return;
    }
    wasMobileOpen.current = true;
    const media = window.matchMedia(mobile);
    function closeOnDesktop(event) {
      if (!event.matches) setMobileOpen(false);
    }
    media.addEventListener("change", closeOnDesktop);
    closeTrigger.current?.focus({ preventScroll: true });
    return () => media.removeEventListener("change", closeOnDesktop);
  }, [mobileOpen]);

  function handleExplorerKeys(event) {
    if (!mobileOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMobile();
      return;
    }
    if (event.key !== "Tab") return;
    const controls = [...event.currentTarget.querySelectorAll("a[href], button:not([disabled])")]
      .filter(control => control.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    const boundary = event.shiftKey ? first : last;
    if (event.target === boundary) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  function closeAfterNavigation() {
    if (mobileOpen) closeMobile();
  }

  const sidebarWidth = clampWidth(Number(width) || 234);

  return <div className="sq-layout" data-collapsed={collapsed} data-mobile-open={mobileOpen}
    data-resizing={dragging} style={{ "--sq-sidebar-width": sidebarWidth + "px" }}>
    <a className="sq-skip" href="#squash-main" inert={mobileOpen || undefined}>Skip to content</a>
    <div className="sq-mobile-header" inert={mobileOpen || undefined}>
      <button ref={mobileTrigger} className="sq-icon-button" type="button" aria-label="Open navigation"
        aria-controls={sidebarId} aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)}><Menu size={20} /></button>
      <span className="sq-wordmark"><i aria-hidden="true" />{workspaceLabel}</span>
    </div>
    {mobileOpen && <div aria-hidden="true" className="sq-mobile-scrim" onClick={closeMobile} />}
    <aside id={sidebarId} aria-label="Workspace explorer" className="sq-explorer"
      role={mobileOpen ? "dialog" : undefined} aria-modal={mobileOpen || undefined} onKeyDown={handleExplorerKeys}>
      <header className="sq-explorer-head">
        <span className="sq-wordmark"><i aria-hidden="true" />{workspaceLabel}</span>
        <button ref={desktopCollapse} className="sq-icon-button sq-desktop-collapse" type="button" title="Collapse navigation"
          aria-label="Collapse navigation" aria-controls={sidebarId} onClick={toggleDesktop}><PanelLeftClose size={17} /></button>
        <button ref={closeTrigger} className="sq-icon-button sq-mobile-close" type="button" aria-label="Close navigation"
          onClick={closeMobile}><X size={20} /></button>
      </header>
      <div className="sq-explorer-body">
        {navigation?.(closeAfterNavigation)}
      </div>
      {accountControls?.(closeAfterNavigation)}
      <button type="button" className="sq-resize" aria-label="Resize sidebar" aria-describedby={sidebarId + "-size"}
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          resizeStart.current = { x: event.clientX, width: sidebarWidth };
          setDragging(true);
        }}
        onPointerMove={event => {
          if (resizeStart.current) setWidth(clampWidth(resizeStart.current.width + event.clientX - resizeStart.current.x));
        }}
        onLostPointerCapture={() => { resizeStart.current = null; setDragging(false); }}
        onKeyDown={event => {
          const size = { ArrowLeft: sidebarWidth - 12, ArrowRight: sidebarWidth + 12, Home: widthLimits.min, End: widthLimits.max }[event.key];
          if (size === undefined) return;
          event.preventDefault();
          setWidth(clampWidth(size));
        }} />
      <span className="sq-sr-only" id={sidebarId + "-size"}>{sidebarWidth} pixels. Use the left and right arrows to resize.</span>
    </aside>
    <main id="squash-main" className="sq-main" tabIndex={-1} aria-label={mainLabel} inert={mobileOpen || undefined}>
      {collapsed && <button ref={desktopExpand} className="sq-icon-button sq-desktop-expand" type="button" title="Expand navigation"
        aria-label="Expand navigation" aria-controls={sidebarId} onClick={toggleDesktop}><PanelLeftOpen size={19} /></button>}
      {children}
    </main>
  </div>;
}
