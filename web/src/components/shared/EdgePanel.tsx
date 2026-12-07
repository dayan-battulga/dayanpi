import { PanelRightClose, PanelRightOpen } from "lucide-react";
import type { ReactNode } from "react";

interface EdgePanelProps {
  title: string;
  titleId: string;
  stripLabel: string; // the folded strip's name
  foldLabel: string;
  openLabel?: string; // the strip's open button; leave it out when the strip's own buttons open the panel
  className?: string; // this panel's own width and padding, on top of .rail's
  width?: number; // open, in px, when it can be dragged wider or narrower
  edge?: ReactNode; // open, on its left edge: the handle that drags it
  actions?: ReactNode; // open, more buttons in its head, before the fold button
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  strip: ReactNode; // what the 76 px strip shows (under its open button, when it has one)
  children: ReactNode; // the open panel, under its title and fold button
}

// A panel pinned to the window's right edge at full height, in the frame's .rail-slot: its title and fold button on the
// top bar's row, and folded, a 76 px strip. The room sidebar on Desk, Pi and Settings, and the Room's notepad.
export function EdgePanel({ title, titleId, stripLabel, foldLabel, openLabel, className = "", width, edge, actions, collapsed, onCollapse, strip, children }: EdgePanelProps) {
  const panel = collapsed ? (
    <aside className={`rail rail-collapsed ${className}`} aria-label={stripLabel}>
      {openLabel != null && (
        <button type="button" className="rail-toggle" aria-label={openLabel} onClick={() => onCollapse(false)}>
          <PanelRightOpen size={18} strokeWidth={1.8} aria-hidden="true" />
        </button>
      )}
      {strip}
    </aside>
  ) : (
    <aside className={`rail ${className}`} aria-labelledby={titleId} style={width == null ? undefined : { width }}>
      {edge}
      <div className="rail-head">
        <h2 id={titleId} className="rail-title">
          {title}
        </h2>
        <span className="rail-actions">
          {actions}
          <button type="button" className="rail-toggle" aria-label={foldLabel} onClick={() => onCollapse(true)}>
            <PanelRightClose size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </span>
      </div>
      {children}
    </aside>
  );
  return panel;
}
