/** Header that stays while the page scrolls: menu toggle, current screen, transformer in work, help and settings. */
import { labelOf, TOOLS, type View } from "../navigation";
import type { Workspace } from "../state/useWorkspace";
import { sessionLabel } from "../workspace";
import { LevelBadge } from "./common";
import { BrandMark, ICONS, RailIcon } from "./Icons";

interface Props {
  data: Workspace;
  railOpen: boolean;
  onRail: () => void;
  view: View;
  onView: (v: View) => void;
}

export default function Topbar({ data: { group, info, worst }, railOpen, onRail, view, onView }: Props) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <button
          type="button"
          className="rail-toggle"
          aria-controls="rail"
          aria-expanded={railOpen}
          title={railOpen ? "Ẩn menu" : "Hiện menu"}
          onClick={onRail}
        >
          <RailIcon open={railOpen} />
          <span className="visually-hidden">{railOpen ? "Ẩn menu" : "Hiện menu"}</span>
        </button>
        {!railOpen && (
          <span className="topbar-brand">
            <BrandMark />
            <span>SFRA Analyzer</span>
          </span>
        )}
        <span className="topbar-view">{labelOf(view)}</span>
        {group && (
          <span className="topbar-context">
            <span className="topbar-tx">
              Máy {info?.name && info.name !== group.key ? `${info.name} (${group.key})` : group.key}
            </span>
            {group.sessions.length > 1 && (
              <span className="topbar-sessions">
                {sessionLabel(group.baselineSession)} → {sessionLabel(group.testSession)}
              </span>
            )}
            {worst[group.key] && <LevelBadge c={worst[group.key]} />}
          </span>
        )}
        <nav className="topbar-tools" aria-label="Trợ giúp và cấu hình">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={view === t.id ? "tool-btn on" : "tool-btn"}
              aria-label={t.label}
              aria-current={view === t.id ? "page" : undefined}
              data-tip={t.label}
              onClick={() => onView(t.id)}
            >
              {ICONS[t.id]}
            </button>
          ))}
        </nav>
      </div>
    </header>
  );
}
