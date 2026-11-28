import { fmtHz, fmtHzShort } from "../core/quality";
import type { Standards } from "../core/standards";

interface Zone {
  label: string;
  f_min: number;
  f_max: number;
  influence?: string;
}

const zonesOf = (std: Standards) => Object.values(((std.iec_zones ?? {}).zones ?? {}) as Record<string, Zone>);

/** Whether the ruleset describes what influences each zone (IEC 60076-18 Annex B.3) */
export const hasZoneNotes = (std: Standards) => zonesOf(std).some((z) => z.influence);

const range = (z: Zone) =>
  z.f_min <= 0 ? `dưới ${fmtHzShort(z.f_max)}` : Number.isFinite(z.f_max) ? `${fmtHzShort(z.f_min)} – ${fmtHzShort(z.f_max)}` : `trên ${fmtHzShort(z.f_min)}`;

/**
 * What influences the response in the frequency zone under the mouse, per IEC 60076-18 Annex B.3,
 * shown next to the pointer while it is over the plots.
 */
export function ZoneTip({ std, freq, x, y }: { std: Standards; freq: number; x: number; y: number }) {
  const iec = std.iec_zones ?? {};
  const zones = zonesOf(std);
  const i = zones.findIndex((z, k) => freq >= z.f_min && (freq < z.f_max || k === zones.length - 1));
  const z = zones[i];
  if (!z?.influence) return null;
  // beside the pointer, flipped to the other side near the right or bottom edge of the window
  const W = 340;
  const left = x + 18 + W > window.innerWidth ? Math.max(8, x - 18 - W) : x + 18;
  const below = y + 18 + 190 > window.innerHeight;
  return (
    <div className="zone-tip" role="status" style={{ left, top: below ? undefined : y + 18, bottom: below ? window.innerHeight - y + 12 : undefined, width: W }}>
      <p className="zone-tip-head">
        <strong>{z.label}</strong> <span>{range(z)}</span>
      </p>
      <p>{z.influence}</p>
      <p className="zone-tip-foot">
        Đang trỏ {fmtHz(freq)}. Căn cứ: {iec.influence_source ?? iec.source}.
      </p>
    </div>
  );
}
