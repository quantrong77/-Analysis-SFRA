/**
 * Device register: substation -> equipment -> phase -> serial number, created and corrected by hand
 * or filled from the measurement files. Each serial number leads to its import and its results.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { StorageStatus } from "../App";
import { LevelBadge } from "../components/common";
import type { Classification } from "../core/dlt911";
import type { TransformerGroup } from "../core/pairing";
import type { GridMode } from "../core/resample";
import type { Standards } from "../core/standards";
import { computeTrend } from "../core/trend";
import type { Trace } from "../core/types";
import {
  addEquipment, addStation, addUnit, PHASES, phaseLabel, serialsUnder, updateEquipment, updateUnit, renameStation,
  type DeviceTree, type NodeRef, type Phase,
} from "../devices";
import { dayKey } from "../core/pairing";
import { sessionLabel, singleSide, type LoadError } from "../workspace";

interface Props {
  std: Standards;
  tree: DeviceTree;
  onTree: (tree: DeviceTree) => void;
  /** a serial number changed: its measurement files follow it */
  onRenameSerial: (from: string, to: string, tree: DeviceTree) => void;
  /** delete a node; its measurement files go with it after a confirmation */
  onDelete: (ref: NodeRef, label: string) => void;
  groups: TransformerGroup[];
  traces: Trace[];
  worst: Record<string, Classification | null>;
  traceCount: Record<string, number>;
  mode: GridMode;
  storage: StorageStatus;
  busy: boolean;
  errors: LoadError[];
  /** serial number in work across the app */
  active: string | null;
  onSelect: (serial: string) => void;
  onImport: (serial: string | null) => void;
  onOpen: (serial: string) => void;
  onTrend: (serial: string) => void;
  onBackup: () => void;
  onRestore: (packages: File[]) => void;
}

/** One-line form: a name, then a button; used to add or rename a node */
function NameForm({ initial = "", label, action, onSubmit }: { initial?: string; label: string; action: string; onSubmit: (v: string) => void }) {
  const [v, setV] = useState(initial);
  useEffect(() => setV(initial), [initial]);
  return (
    <form
      className="node-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (v.trim() && v.trim() !== initial) onSubmit(v.trim());
      }}
    >
      <label className="field">
        <span>{label}</span>
        <input value={v} onChange={(e) => setV(e.target.value)} />
      </label>
      <button type="submit" disabled={!v.trim() || v.trim() === initial}>
        {action}
      </button>
    </form>
  );
}

export default function DevicesView(p: Props) {
  const restoreInput = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const t = p.tree;
  const [sel, setSel] = useState<NodeRef | null>(p.active && t.units.some((u) => u.serial === p.active) ? { kind: "unit", serial: p.active } : null);
  const [problem, setProblem] = useState("");
  // the selected node may disappear (deleted, renamed): fall back to nothing selected
  const exists =
    !sel ||
    (sel.kind === "station" ? t.stations.some((s) => s.id === sel.id) : sel.kind === "equipment" ? t.equipment.some((e) => e.id === sel.id) : t.units.some((u) => u.serial === sel.serial));
  const cur = exists ? sel : null;

  const trend = useMemo(() => {
    const out: Record<string, { warnings: number; insufficient: boolean }> = {};
    for (const g of p.groups) {
      if (g.sessions.length < 2) continue;
      const tr = computeTrend(p.traces.filter((x) => x.transformerKey === g.key), g.baselineSession, p.std, p.mode);
      out[g.key] = { warnings: tr.series.filter((s) => s.status.id === "warning").length, insufficient: tr.series.every((s) => s.status.id === "insufficient") };
    }
    return out;
  }, [p.groups, p.traces, p.std, p.mode]);

  const groupOf = (serial: string) => p.groups.find((g) => g.key === serial);
  const apply = (next: DeviceTree | null, msg = "") => {
    if (!next) {
      setProblem(msg);
      return false;
    }
    setProblem("");
    p.onTree(next);
    return true;
  };

  const isSel = (r: NodeRef) =>
    !!cur && cur.kind === r.kind && (r.kind === "unit" ? (cur as { serial: string }).serial === r.serial : (cur as { id: string }).id === (r as { id: string }).id);

  return (
    <div className="view devices-view">
      <header className="view-head split">
        <div>
          <h1>Thiết bị</h1>
          <p className="lede">Trạm, thiết bị, pha và số chế tạo. Thông tin lấy từ file đo khi nhập dữ liệu; sửa ở đây nếu file ghi sai.</p>
        </div>
        <div className="row gap wrap">
          <button className={adding ? "" : "primary"} onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
            {adding ? "Đóng" : "+ Thêm thiết bị, pha"}
          </button>
          <button
            onClick={() => {
              const [next, st] = addStation(t, `Trạm mới ${t.stations.length + 1}`);
              p.onTree(next);
              setSel({ kind: "station", id: st.id });
            }}
          >
            Thêm trạm
          </button>
          <button onClick={() => p.onImport(cur?.kind === "unit" ? cur.serial : null)}>Nhập dữ liệu</button>
        </div>
      </header>
      {adding && (
        <QuickAdd
          tree={t}
          onDone={(tree, serial) => {
            p.onTree(tree);
            p.onSelect(serial);
            setSel({ kind: "unit", serial });
            setAdding(false);
          }}
        />
      )}

      {t.stations.length === 0 ? (
        <section className="panel empty">
          <h2>Chưa có thiết bị nào</h2>
          <p>
            Bấm + Thêm thiết bị, pha để khai báo trạm, thiết bị, pha và số chế tạo trong một lần (hoặc Thêm trạm rồi thêm dần), hoặc vào Nhập dữ liệu: trạm, thiết bị, pha và số chế tạo được lấy từ file đo và
            tự thêm vào đây.
          </p>
          <p className="muted">File chỉ lưu trong trình duyệt của máy này, không gửi lên máy chủ.</p>
        </section>
      ) : (
        <div className="devices">
          <nav className="device-tree" aria-label="Cây thiết bị">
            <ul>
              {t.stations.map((st) => (
                <li key={st.id}>
                  <button type="button" className={isSel({ kind: "station", id: st.id }) ? "node station on" : "node station"} onClick={() => setSel({ kind: "station", id: st.id })}>
                    {st.name}
                  </button>
                  <ul>
                    {t.equipment
                      .filter((e) => e.stationId === st.id)
                      .map((eq) => (
                        <li key={eq.id}>
                          <button type="button" className={isSel({ kind: "equipment", id: eq.id }) ? "node equipment on" : "node equipment"} onClick={() => setSel({ kind: "equipment", id: eq.id })}>
                            {eq.name}
                          </button>
                          <ul>
                            {t.units
                              .filter((u) => u.equipmentId === eq.id)
                              .sort((a, b) => PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase))
                              .map((u) => {
                                const w = p.worst[u.serial];
                                const n = p.traceCount[u.serial] ?? 0;
                                return (
                                  <li key={u.serial}>
                                    <button
                                      type="button"
                                      className={isSel({ kind: "unit", serial: u.serial }) ? "node unit on" : "node unit"}
                                      onClick={() => {
                                        setSel({ kind: "unit", serial: u.serial });
                                        p.onSelect(u.serial);
                                      }}
                                    >
                                      <span className="unit-phase">{phaseLabel(u.phase)}</span>
                                      <span className="unit-serial">SCT {u.serial}</span>
                                      {w ? <LevelBadge c={w} /> : <span className="unit-state">{n ? `${n} đường đo` : "Chưa có dữ liệu"}</span>}
                                    </button>
                                  </li>
                                );
                              })}
                          </ul>
                        </li>
                      ))}
                  </ul>
                </li>
              ))}
            </ul>
          </nav>

          <section className="device-panel" aria-live="polite">
            {problem && <p className="note">{problem}</p>}
            {!cur && <p className="muted">Chọn một trạm, thiết bị hoặc số chế tạo trong cây để xem và sửa.</p>}

            {cur?.kind === "station" &&
              (() => {
                const st = t.stations.find((s) => s.id === cur.id)!;
                const eqs = t.equipment.filter((e) => e.stationId === st.id);
                return (
                  <>
                    <p className="node-kind">Trạm</p>
                    <h2>{st.name}</h2>
                    <NameForm initial={st.name} label="Tên trạm" action="Đổi tên" onSubmit={(v) => p.onTree(renameStation(t, st.id, v))} />
                    <h3>Thiết bị ({eqs.length})</h3>
                    {eqs.length > 0 && (
                      <ul className="node-list">
                        {eqs.map((e) => (
                          <li key={e.id}>
                            <button type="button" className="link" onClick={() => setSel({ kind: "equipment", id: e.id })}>
                              {e.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <NameForm
                      label="Thêm thiết bị (ví dụ AT1, T2)"
                      action="Thêm thiết bị"
                      onSubmit={(v) => {
                        const [next, eq] = addEquipment(t, st.id, v);
                        p.onTree(next);
                        setSel({ kind: "equipment", id: eq.id });
                      }}
                    />
                    <div className="node-danger">
                      <button className="danger" onClick={() => p.onDelete({ kind: "station", id: st.id }, `trạm ${st.name}`)}>
                        Xóa trạm
                      </button>
                    </div>
                  </>
                );
              })()}

            {cur?.kind === "equipment" &&
              (() => {
                const eq = t.equipment.find((e) => e.id === cur.id)!;
                const st = t.stations.find((s) => s.id === eq.stationId);
                const units = t.units.filter((u) => u.equipmentId === eq.id);
                return (
                  <>
                    <p className="node-kind">Thiết bị, trạm {st?.name}</p>
                    <h2>{eq.name}</h2>
                    <NameForm initial={eq.name} label="Tên thiết bị" action="Đổi tên" onSubmit={(v) => p.onTree(updateEquipment(t, eq.id, { name: v }))} />
                    <label className="field node-move">
                      <span>Thuộc trạm</span>
                      <select value={eq.stationId} onChange={(e) => p.onTree(updateEquipment(t, eq.id, { stationId: e.target.value }))}>
                        {t.stations.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <h3>Pha và số chế tạo ({units.length})</h3>
                    {units.length > 0 && (
                      <ul className="node-list">
                        {units.map((u) => (
                          <li key={u.serial}>
                            <button type="button" className="link" onClick={() => setSel({ kind: "unit", serial: u.serial })}>
                              {phaseLabel(u.phase)}, SCT {u.serial}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <UnitForm
                      action="Thêm số chế tạo"
                      onSubmit={(phase, serial) => {
                        if (apply(addUnit(t, eq.id, phase, serial), `Số chế tạo ${serial} đã có trong danh sách.`)) setSel({ kind: "unit", serial: serial.trim() });
                      }}
                    />
                    <div className="node-danger">
                      <button className="danger" onClick={() => p.onDelete({ kind: "equipment", id: eq.id }, `thiết bị ${eq.name}`)}>
                        Xóa thiết bị
                      </button>
                    </div>
                  </>
                );
              })()}

            {cur?.kind === "unit" &&
              (() => {
                const u = t.units.find((x) => x.serial === cur.serial)!;
                const eq = t.equipment.find((e) => e.id === u.equipmentId);
                const st = eq && t.stations.find((s) => s.id === eq.stationId);
                const g = groupOf(u.serial);
                const tr = trend[u.serial];
                return (
                  <>
                    <p className="node-kind">
                      {st?.name} › {eq?.name}
                    </p>
                    <h2>
                      {phaseLabel(u.phase)}, SCT {u.serial}
                    </h2>
                    <UnitForm
                      initialPhase={u.phase}
                      initialSerial={u.serial}
                      action="Lưu"
                      onSubmit={(phase, serial) => {
                        const next = updateUnit(t, u.serial, { phase, serial });
                        if (!next) {
                          setProblem(`Số chế tạo ${serial} đã có trong danh sách.`);
                          return;
                        }
                        setProblem("");
                        if (serial.trim() !== u.serial) {
                          p.onRenameSerial(u.serial, serial.trim(), next);
                          setSel({ kind: "unit", serial: serial.trim() });
                        } else p.onTree(next);
                      }}
                    />
                    <label className="field node-move">
                      <span>Thuộc thiết bị</span>
                      <select value={u.equipmentId} onChange={(e) => apply(updateUnit(t, u.serial, { equipmentId: e.target.value }))}>
                        {t.stations.map((s) => (
                          <optgroup key={s.id} label={s.name}>
                            {t.equipment
                              .filter((e) => e.stationId === s.id)
                              .map((e) => (
                                <option key={e.id} value={e.id}>
                                  {e.name}
                                </option>
                              ))}
                          </optgroup>
                        ))}
                      </select>
                    </label>
                    {
                      <dl className="unit-facts">
                        <div>
                          <dt>Đường đo</dt>
                          <dd>{p.traceCount[u.serial] ?? 0}</dd>
                        </div>
                        {(() => {
                          // the two sessions compared, each with its number of curves
                          const side = g ? singleSide(g) : null;
                          const count = (s: string) => p.traces.filter((x) => x.transformerKey === u.serial && dayKey(x.testDate) === s).length;
                          const show = (s: string) => `${sessionLabel(s)} (${count(s)} đường đo)`;
                          return (
                            <>
                              <div>
                                <dt>Baseline</dt>
                                <dd>{!g || side === "test" ? <span className="muted">Chưa có</span> : show(g.baselineSession)}</dd>
                              </div>
                              <div>
                                <dt>Lần đo</dt>
                                <dd>{!g || side === "baseline" ? <span className="muted">Chưa có</span> : show(g.testSession)}</dd>
                              </div>
                              {g && g.sessions.length > 2 && (
                                <div>
                                  <dt>Các kỳ đo</dt>
                                  <dd>{g.sessions.map(sessionLabel).join(", ")}</dd>
                                </div>
                              )}
                            </>
                          );
                        })()}
                        <div>
                          <dt>Mức nặng nhất</dt>
                          <dd>{p.worst[u.serial] ? <LevelBadge c={p.worst[u.serial]} /> : <span className="muted">Chưa có cặp để so</span>}</dd>
                        </div>
                        <div>
                          <dt>Xu hướng</dt>
                          <dd>
                            {!tr ? (
                              <span className="muted">Một kỳ đo</span>
                            ) : tr.warnings ? (
                              <span className="badge trend-warning">{tr.warnings} phép đo cảnh báo</span>
                            ) : tr.insufficient ? (
                              <span className="muted">{p.std.trend.statuses.insufficient.label}</span>
                            ) : (
                              <span className="badge trend-stable">{p.std.trend.statuses.stable.label}</span>
                            )}
                          </dd>
                        </div>
                      </dl>
                    }
                    <div className="row gap wrap">
                      <button className="primary" onClick={() => p.onImport(u.serial)}>
                        Nhập dữ liệu
                      </button>
                      <button disabled={!p.worst[u.serial]} onClick={() => p.onOpen(u.serial)}>
                        Kết quả kỳ đo
                      </button>
                      <button disabled={!tr} onClick={() => p.onTrend(u.serial)}>
                        Xu hướng
                      </button>
                    </div>
                    <div className="node-danger">
                      <button className="danger" onClick={() => p.onDelete({ kind: "unit", serial: u.serial }, `số chế tạo ${u.serial}`)}>
                        Xóa số chế tạo
                      </button>
                      {serialsUnder(t, { kind: "unit", serial: u.serial }).length > 0 && (p.traceCount[u.serial] ?? 0) > 0 && (
                        <span className="muted small">Xóa cả {p.traceCount[u.serial]} đường đo của số chế tạo này.</span>
                      )}
                    </div>
                  </>
                );
              })()}
          </section>
        </div>
      )}

      <section className="panel">
        <h2>Lưu trữ</h2>
        <p className={p.storage.ok ? "muted" : "note"}>
          {p.storage.message} {p.storage.ok && `${p.storage.fileCount} file gốc đang lưu.`}
        </p>
        <p className="muted small">
          Dữ liệu chỉ nằm trong trình duyệt của máy này và sẽ mất nếu xóa dữ liệu trình duyệt. Nên sao lưu định kỳ; file sao lưu (.zip) chứa file đo gốc,
          cây thiết bị và các chỉnh sửa, khôi phục được trên máy khác.
        </p>
        <div className="row gap wrap">
          <button onClick={p.onBackup} disabled={!p.storage.ok || !p.storage.fileCount || p.busy}>
            Sao lưu (.zip)
          </button>
          <button onClick={() => restoreInput.current?.click()} disabled={p.busy}>
            Khôi phục từ file sao lưu…
          </button>
          <input
            ref={restoreInput}
            type="file"
            accept=".zip"
            multiple
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length) p.onRestore(files);
              e.target.value = "";
            }}
          />
          {p.busy && <span className="muted">Đang xử lý…</span>}
        </div>
        {p.errors.length > 0 && (
          <ul className="warns">
            {p.errors.map((e, i) => (
              <li key={i} className="warning">
                {e.file}: {e.message}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Substation, equipment, phase and serial number typed in one go: existing names are reused */
function QuickAdd({ tree, onDone }: { tree: DeviceTree; onDone: (tree: DeviceTree, serial: string) => void }) {
  const [station, setStation] = useState(tree.stations[0]?.name ?? "");
  const [equipment, setEquipment] = useState("");
  const [phase, setPhase] = useState<Phase>("3 pha");
  const [serial, setSerial] = useState("");
  const [error, setError] = useState("");
  const st = tree.stations.find((x) => x.name.trim().toLowerCase() === station.trim().toLowerCase());
  const eqNames = st ? tree.equipment.filter((e) => e.stationId === st.id).map((e) => e.name) : [];
  return (
    <form
      className="quick-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!station.trim() || !equipment.trim() || !serial.trim()) return;
        let t = tree;
        let stId = st?.id;
        if (!stId) {
          const [next, made] = addStation(t, station);
          t = next;
          stId = made.id;
        }
        let eq = t.equipment.find((x) => x.stationId === stId && x.name.trim().toLowerCase() === equipment.trim().toLowerCase());
        if (!eq) {
          const [next, made] = addEquipment(t, stId, equipment);
          t = next;
          eq = made;
        }
        const done = addUnit(t, eq.id, phase, serial);
        if (!done) {
          setError(`Số chế tạo ${serial.trim()} đã có trong cây thiết bị.`);
          return;
        }
        onDone(done, serial.trim());
      }}
    >
      <label className="field">
        <span>Trạm</span>
        <input list="qa-stations" value={station} onChange={(e) => setStation(e.target.value)} required />
      </label>
      <label className="field">
        <span>Thiết bị</span>
        <input list="qa-equipment" value={equipment} onChange={(e) => setEquipment(e.target.value)} placeholder="Ví dụ AT1" required />
      </label>
      <label className="field">
        <span>Pha</span>
        <select value={phase} onChange={(e) => setPhase(e.target.value as Phase)}>
          {PHASES.map((x) => (
            <option key={x} value={x}>
              {phaseLabel(x)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Số chế tạo</span>
        <input value={serial} onChange={(e) => setSerial(e.target.value)} required />
      </label>
      <button type="submit" className="primary">
        Thêm và chọn
      </button>
      {error && <p className="note">{error}</p>}
      <datalist id="qa-stations">
        {tree.stations.map((x) => (
          <option key={x.id} value={x.name} />
        ))}
      </datalist>
      <datalist id="qa-equipment">
        {eqNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </form>
  );
}

/** Phase and serial number of a unit, to add one or to correct it */
function UnitForm({ initialPhase = "3 pha", initialSerial = "", action, onSubmit }: { initialPhase?: Phase; initialSerial?: string; action: string; onSubmit: (phase: Phase, serial: string) => void }) {
  const [phase, setPhase] = useState<Phase>(initialPhase);
  const [serial, setSerial] = useState(initialSerial);
  useEffect(() => {
    setPhase(initialPhase);
    setSerial(initialSerial);
  }, [initialPhase, initialSerial]);
  const changed = phase !== initialPhase || serial.trim() !== initialSerial;
  return (
    <form
      className="node-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (serial.trim() && changed) onSubmit(phase, serial.trim());
      }}
    >
      <label className="field">
        <span>Pha</span>
        <select value={phase} onChange={(e) => setPhase(e.target.value as Phase)}>
          {PHASES.map((x) => (
            <option key={x} value={x}>
              {phaseLabel(x)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Số chế tạo</span>
        <input value={serial} onChange={(e) => setSerial(e.target.value)} />
      </label>
      <button type="submit" disabled={!serial.trim() || !changed}>
        {action}
      </button>
      {initialSerial && serial.trim() !== initialSerial && serial.trim() && (
        <span className="muted small">Các file đo của số chế tạo {initialSerial} chuyển theo số mới.</span>
      )}
    </form>
  );
}
