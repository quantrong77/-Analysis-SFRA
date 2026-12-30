/** The screens of the app: how they are grouped in the menus and the address of each one. */
export type View = "overview" | "import" | "results" | "detail" | "trend" | "compare" | "report" | "training" | "standards" | "help" | "about";

export interface NavItem {
  id: View;
  label: string;
}

/** Sidebar: learning apart from the work on real measurements, each part under its own heading */
export const NAV_GROUPS: { id: string; label: string; items: NavItem[] }[] = [
  { id: "learn", label: "Huấn luyện", items: [{ id: "training", label: "Huấn luyện SFRA" }] },
  {
    id: "test",
    label: "Thí nghiệm",
    items: [
      { id: "overview", label: "Thiết bị" },
      { id: "import", label: "Nhập dữ liệu" },
      { id: "results", label: "Kết quả kỳ đo" },
    ],
  },
];

/** Tabs of the results screen */
export const RESULT_TABS: (NavItem & { short: string })[] = [
  { id: "results", label: "Tổng hợp", short: "Tổng hợp" },
  { id: "detail", label: "Chi tiết phép đo", short: "Chi tiết" },
  { id: "trend", label: "Xu hướng", short: "Xu hướng" },
  { id: "compare", label: "So sánh tham khảo", short: "So sánh" },
  { id: "report", label: "Báo cáo", short: "Báo cáo" },
];
export const RESULT_VIEWS = new Set<View>(RESULT_TABS.map((t) => t.id));

/** Icon buttons at the right of the header, in this order */
export const TOOLS: NavItem[] = [
  { id: "help", label: "Hướng dẫn sử dụng" },
  { id: "about", label: "Giới thiệu" },
  { id: "standards", label: "Cấu hình" },
];

const NAV: NavItem[] = [...NAV_GROUPS.flatMap((g) => g.items), ...TOOLS];
export const navOf = (v: View): View => (RESULT_VIEWS.has(v) ? "results" : v);

export const needsResults = (v: View): boolean => v === "results" || v === "detail" || v === "report";

/** Name of a screen as the header shows it */
export const labelOf = (v: View): string =>
  RESULT_VIEWS.has(v) ? `Kết quả kỳ đo › ${RESULT_TABS.find((t) => t.id === v)?.label ?? ""}` : (NAV.find((n) => n.id === v)?.label ?? "");

/** Address of each screen, after "#/". Only the screen is in it, never the device: serial numbers stay out of links. */
const PATHS: Record<View, string> = {
  overview: "thiet-bi", import: "nhap-du-lieu", results: "ket-qua", detail: "chi-tiet", trend: "xu-huong", compare: "so-sanh", report: "bao-cao",
  training: "huan-luyen", standards: "cau-hinh", help: "huong-dan", about: "gioi-thieu",
};

export const hashOf = (v: View): string => `#/${PATHS[v]}`;

/** Screen of an address; the first screen when it has none, null when it is not one of ours */
export function viewOfHash(hash: string): View | null {
  if (!hash || hash === "#" || hash === "#/") return "overview";
  // links inside the user guide and the theory pages belong to their screen
  if (hash.startsWith("#help-")) return "help";
  if (hash.startsWith("#th-")) return "training";
  return (Object.keys(PATHS) as View[]).find((v) => hashOf(v) === hash) ?? null;
}
