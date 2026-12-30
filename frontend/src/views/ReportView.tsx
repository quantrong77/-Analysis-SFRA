import { useState } from "react";
import { Packer } from "docx";

import type { PairResult } from "../core/analysis";
import type { TransformerGroup } from "../core/pairing";
import { transformerConclusion } from "../core/rules";
import type { Standards } from "../core/standards";
import { buildReport, fileName } from "../report/docxBuilder";
import { INFO_FIELDS, type ReportInfo } from "../report/info";
import type { RowResult } from "../workspace";
import type { TraceColors } from "../charts/figures";

interface Props {
  std: Standards;
  group: TransformerGroup;
  results: RowResult[];
  info: ReportInfo;
  onInfo: (info: ReportInfo) => void;
  onReset: () => void;
  /** Curve colours chosen by the user, used in the report charts too */
  colors: TraceColors;
}

export default function ReportView({ std, results, info, onInfo, onReset, colors }: Props) {
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ok = results.flatMap((r) => (r.result ? [r.result] : []));
  const skipped = results.filter((r) => !r.result).map((r) => ({ label: `${r.row.index ?? ""} ${r.row.label}`.trim(), reason: r.error ?? "" }));
  const conclusion = ok.length ? transformerConclusion(ok, std) : null;
  const name = fileName(info, std);

  const exportDocx = async () => {
    if (!conclusion) return;
    setError(null);
    try {
      setProgress("Đang vẽ giản đồ…");
      const { renderPairImages } = await import("../report/images");
      const key = (r: PairResult) => `${r.index ?? ""}|${r.label}`;
      const images = await renderPairImages(ok, std, key, (d, t) => setProgress(`Đang vẽ giản đồ ${d}/${t}…`), colors);
      setProgress("Đang tạo file Word…");
      const doc = buildReport({ std, info, results: ok, skipped, conclusion, images, imageKey: key, generatedAt: new Date() });
      const blob = await Packer.toBlob(doc);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      setProgress(null);
    } catch (e) {
      setError((e as Error).message);
      setProgress(null);
    }
  };

  return (
    <div className="view">
      <header className="view-head split">
        <div>
          <h1>Báo cáo Word</h1>
          <p className="lede">
            Báo cáo {ok.length} phép đo, lần đo {info.testDate} so với baseline {info.baselineDate}. Kiểm tra thông tin chung trước khi xuất.
          </p>
        </div>
        <button className="primary issue" disabled={!conclusion || progress !== null} onClick={exportDocx}>
          Xuất báo cáo .docx
        </button>
      </header>
      <p className="muted small">Tên file: {name}</p>
      {progress && <p className="muted">{progress}</p>}
      {error && <p className="err">Lỗi khi tạo báo cáo: {error}</p>}

      <section className="panel">
        <div className="row between wrap">
          <h2>Thông tin chung</h2>
          <button className="link" onClick={onReset}>
            Lấy lại từ file đo
          </button>
        </div>
        <p className="muted small">
          Điền sẵn từ metadata trong file đo; ô trống là thông tin file không có. Sửa trước khi xuất báo cáo.
        </p>
        <div className="form-grid">
          {INFO_FIELDS.map((f) => (
            <label key={f.key} className={f.wide ? "field wide" : "field"}>
              <span>{f.label}</span>
              <input
                value={String(info[f.key])}
                readOnly={f.fromSession}
                title={f.fromSession ? "Theo kỳ đo đang chọn; sửa ngày đo ở mục Nhập dữ liệu (Sửa ngày)" : undefined}
                onChange={(e) => onInfo({ ...info, [f.key]: e.target.value })}
              />
              {f.fromSession && <span className="small">Theo kỳ đo đang chọn. Sửa ở Nhập dữ liệu, nút Sửa ngày.</span>}
            </label>
          ))}
          <label className="check field-row">
            <input type="checkbox" checked={info.decimalComma} onChange={(e) => onInfo({ ...info, decimalComma: e.target.checked })} />
            Dấu thập phân kiểu Việt Nam (dấu phẩy)
          </label>
        </div>
      </section>

      <section className="panel">
        <h2>Bố cục báo cáo</h2>
        <ol className="outline">
          <li>Tiêu đề: {(std.report.title_template as string).replace("{name}", info.name || "–").replace("{substation}", info.substation || "–")}</li>
          <li>Thông tin chung (bảng trên)</li>
          <li>Phương pháp: công thức DL/T 911 Phụ lục A, dải tần, Bảng A.1, chế độ căn lưới, phiên bản bộ quy tắc {std.versionTag}</li>
          <li>Bảng tổng hợp {ok.length} phép đo và nhận xét</li>
          <li>Chi tiết từng phép đo: giản đồ Bode biên độ và góc pha, bảng tính trung gian, cảnh báo</li>
          <li>Kết luận: MBA / Ngày thí nghiệm / Đánh giá / Hành động</li>
          <li>Tài liệu tham khảo</li>
        </ol>
        {conclusion && (
          <>
            <h3>Nhận xét sẽ in trong báo cáo</h3>
            <p>{conclusion.text}</p>
          </>
        )}
        {skipped.length > 0 && <p className="note">Không đưa vào báo cáo: {skipped.map((s) => s.label).join(", ")}.</p>}
        <p className="muted small">
          Font {std.report.font} {std.report.font_size_pt} pt (bảng {std.report.table_font_size_pt} pt), khổ A4, số liệu {std.report.decimals} chữ số
          thập phân. Mỗi phép đo kèm tóm tắt dịch đỉnh cộng hưởng và bảng các đỉnh/hố cần chú ý.
        </p>
      </section>
    </div>
  );
}
