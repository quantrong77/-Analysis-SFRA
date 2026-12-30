/**
 * Line icons on a 24×24 grid, stroke 2 with round ends: the drawing of Site Test Report (lucide, ISC licence).
 * Common actions use the lucide shapes; the screens of the measurement use electrical symbols and the curves
 * the test engineer sees: transformer, response curve, resonance, shifted winding.
 */
import type { ReactNode } from "react";

const Ic = ({ children }: { children: ReactNode }) => (
  <svg className="ic" viewBox="0 0 24 24" aria-hidden focusable="false" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

export const ICONS: Record<string, JSX.Element> = {
  // power transformer: three bushings on the tank, cooling fins, wheels
  overview: (
    <Ic>
      <path d="M7 9V3M12 9V3M17 9V3" />
      <rect x="3" y="9" width="18" height="10" rx="1" />
      <path d="M8 13v2.5M12 13v2.5M16 13v2.5M7 22h.01M17 22h.01" />
    </Ic>
  ),
  // measurement file taken in
  import: (
    <Ic>
      <path d="M4 11V4a2 2 0 0 1 2-2h8.5L20 7.5V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1" />
      <path d="M14 2v6h6M2 15h10M9 18l3-3-3-3" />
    </Ic>
  ),
  // one verdict per measurement
  results: (
    <Ic>
      <path d="M3 5.5 4.5 7 7.5 4M3 12l1.5 1.5 3-3M3 18.5 4.5 20l3-3M12 5.5h9M12 12h9M12 18.5h9" />
    </Ic>
  ),
  // response of an open-circuit measurement: falls to the core resonance, rises, falls
  detail: (
    <Ic>
      <path d="M3 3v18h18" />
      <path d="M7 5c1.5 1 2.5 11 4 11s2-9 4-9 2.5 5 5 7" />
    </Ic>
  ),
  // Rxy of successive tests, going down to the threshold
  trend: (
    <Ic>
      <path d="M3 3v18h18" />
      <path d="M7.5 6.5 13 8.5l6 5M7.5 6.5h.01M13 8.5h.01M19 13.5h.01" />
      <path d="M7 17h2M12 17h2M17 17h2" />
    </Ic>
  ),
  // two curves of the same winding set side by side
  compare: (
    <Ic>
      <path d="M2 9c3 0 3-6 6-6s4.5 9 8 9 4-4 6-4" />
      <path d="M2 18c3 0 3-6 6-6s4.5 9 8 9 4-4 6-4" opacity=".55" />
    </Ic>
  ),
  // sheet with a curve over its text
  report: (
    <Ic>
      <path d="M6 2h8.5L20 7.5V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" />
      <path d="M14 2v6h6M8 13.5c1.5 0 1.5-3 3-3s1.5 3 3 3h2M8 18h8" />
    </Ic>
  ),
  // winding model of the lessons: series inductance, capacitance to earth
  training: (
    <Ic>
      <path d="M2 9h1.5a3 3 0 0 1 6 0 3 3 0 0 1 6 0H22M18.5 9v4.5M15 13.5h7M15 17.5h7M18.5 17.5V22" />
    </Ic>
  ),
  help: (
    <Ic>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01" />
    </Ic>
  ),
  about: (
    <Ic>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4M12 8h.01" />
    </Ic>
  ),
  // settings of the thresholds
  standards: (
    <Ic>
      <path d="M3 5h9M16 5h5M3 12h3M10 12h11M3 19h11M18 19h3M14 3v4M8 10v4M16 17v4" />
    </Ic>
  ),
};

/** Menu toggle: a panel with its left column, open or folded away. */
export function RailIcon({ open }: { open: boolean }) {
  return (
    <Ic>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18" />
      {open ? <path d="m16 15-3-3 3-3" /> : <path d="m14 9 3 3-3 3" />}
    </Ic>
  );
}

/** Brand mark: the transformer symbol over its frequency response, on the orange tile of Site Test Report. */
export function BrandMark() {
  return (
    <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden fill="none" stroke="var(--brand)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <rect width="40" height="40" rx="8" fill="var(--spark)" stroke="none" />
      <circle cx="15.5" cy="14" r="7.5" />
      <circle cx="24.5" cy="14" r="7.5" />
      <path d="M6 27h8c3.5 0 3 7 6 7s2.5-7 6-7h8" />
    </svg>
  );
}

/** Icons of the tabs of one measurement */
export const TAB_ICONS: Record<string, JSX.Element> = {
  // Bode diagram: magnitude over phase
  compare: (
    <Ic>
      <path d="M3 3v18h18" />
      <path d="M7 4c3 0 3 6 5.5 6S16 6 21 6M7 14h6v3.5h8" />
    </Ic>
  ),
  // Rxy: the frequency axis cut into the low, medium and high bands
  dlt911: (
    <Ic>
      <path d="M2 10c3 0 3-6 6-6s4 8 7 8 4-5 7-5M2 19h20M2 16.5v5M9 16.5v5M15.5 16.5v5M22 16.5v5" />
    </Ic>
  ),
  // failure mode: discs of a winding, one pushed out of line
  ieee: (
    <Ic>
      <path d="M12 2v2.5M5 6.5h14M5 11h9M12 15.5h9M5 20h14" />
    </Ic>
  ),
  // resonance: a peak and a trough, both marked
  peaks: (
    <Ic>
      <path d="M2 13c3 0 3-5 5-5s3 9 6 9 3-7 9-7" />
      <path d="M7 3v1.5M13 20.5V22M5 3h4M11 22h4" />
    </Ic>
  ),
  // indices: the area between the two curves
  tb812: (
    <Ic>
      <path d="M2 8c6-6 11 3 20-3M2 17c6-3 11 5 20 1M8 9.5v3M15 9.5v6" />
    </Ic>
  ),
};

/** Small signs of the controls */
export const TOOL_ICONS = {
  settings: ICONS.standards,
  // one band picked out on the logarithmic frequency grid
  zone: (
    <Ic>
      <path d="M3 4v16M21 4v16" />
      <rect x="8" y="4" width="8" height="16" rx="1" />
      <path d="M12 8h.01M12 12v4" />
    </Ic>
  ),
  check: (
    <Ic>
      <path d="M20 6 9 17l-5-5" />
    </Ic>
  ),
  prev: (
    <Ic>
      <path d="m15 18-6-6 6-6" />
    </Ic>
  ),
  next: (
    <Ic>
      <path d="m9 18 6-6-6-6" />
    </Ic>
  ),
};
