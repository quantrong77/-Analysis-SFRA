/** Tabs of the results screen. */
import { RESULT_TABS, type View } from "../navigation";
import { ICONS } from "./Icons";

export default function ResultTabs({ view, onView, disabled }: { view: View; onView: (v: View) => void; disabled: (v: View) => boolean }) {
  return (
    <div className="tabs result-tabs" role="tablist" aria-label="Kết quả kỳ đo">
      {RESULT_TABS.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={view === t.id}
          className={view === t.id ? "tab on" : "tab"}
          disabled={disabled(t.id)}
          title={t.label}
          onClick={() => onView(t.id)}
        >
          {ICONS[t.id]}
          <span>{t.short}</span>
        </button>
      ))}
    </div>
  );
}
