// frontend/src/pages/IncidentAccident/function/pedestrian.jsx
import React, { useState, useMemo } from "react";

/* ---------- ข้อมูลตัวอย่าง (เปลี่ยนเป็นข้อมูลจาก API) ---------- */
const LOCATIONS = ["All Points", "สุวินทวงศ์", "สีหบุราณุกิจ"];
const SV = "สุวินทวงศ์";
const SH = "สีหบุราณุกิจ";

const EVENTS = [
  { id: "INC-2568-1270", place: SH, dir: "in",  date: "2026-10-06", time: "23:44" },
  { id: "INC-2568-1263", place: SV, dir: "in",  date: "2026-10-06", time: "20:03" },
  { id: "INC-2568-1284", place: SH, dir: "out", date: "2026-10-06", time: "16:45" },
  { id: "INC-2568-1259", place: SV, dir: "in",  date: "2026-10-06", time: "16:33" },
  { id: "INC-2568-1251", place: SV, dir: "in",  date: "2026-10-06", time: "12:26" },
  { id: "INC-2568-1248", place: SV, dir: "in",  date: "2026-10-06", time: "12:08" },
  { id: "INC-2568-1242", place: SH, dir: "out", date: "2026-10-06", time: "10:47" },
  { id: "INC-2568-1236", place: SH, dir: "out", date: "2026-10-06", time: "09:00" },
  { id: "INC-2568-1230", place: SH, dir: "out", date: "2026-10-06", time: "07:25" },
  { id: "INC-2568-1224", place: SV, dir: "in",  date: "2026-10-06", time: "06:38" },
  { id: "INC-2568-1221", place: SH, dir: "out", date: "2026-10-06", time: "06:10" },
  { id: "INC-2568-1215", place: SV, dir: "out", date: "2026-10-06", time: "03:50" },
];

const MARKERS = [
  { x: 27, y: 27 },
  { x: 31, y: 21 },
];

const PAGE_SIZE = 9;
const IN_COLOR = "#00b97f";
const OUT_COLOR = "#f87171";

const THAI_MONTHS_ABBR = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const toInputStr = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const formatThaiDate = (str) => {
  const [y, m, d] = str.split("-").map(Number);
  return `${d} ${THAI_MONTHS_ABBR[m - 1]} ${y + 543}`;
};
const formatNumDate = (str) => {
  const [y, m, d] = str.split("-");
  return `${d}/${m}/${Number(y) + 543}`;
};

/* ---------- กราฟแท่ง ขาเข้า (ขึ้น) / ขาออก (ลง) ---------- */
const W = 1000, H = 250, PL = 44, PR = 16, PT = 12, PB = 40;
const STEP_X = (W - PL - PR) / 24;
const cx = (i) => PL + (i + 0.5) * STEP_X;

function DirectionChart({ buckets }) {
  const maxIn = Math.max(2, ...buckets.map((b) => b.in));
  const maxOut = Math.max(1, ...buckets.map((b) => b.out));
  const step = Math.max(maxIn, maxOut) > 4 ? 1 : 0.5;
  const top = Math.ceil(maxIn / step) * step;
  const bot = Math.ceil(maxOut / step) * step;
  const yv = (v) => PT + ((top - v) / (top + bot)) * (H - PT - PB);

  const ticks = [];
  for (let v = top; v >= -bot - 1e-9; v -= step) ticks.push(Number(v.toFixed(2)));

  return (
    <div className="pd-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="กราฟรถขาเข้า ขาออก ตามช่วงเวลา">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PL} x2={W - PR} y1={yv(v)} y2={yv(v)} className="ia-grid" />
            <text x={PL - 10} y={yv(v) + 3} textAnchor="end" className="ia-tick">{Math.abs(v)}</text>
          </g>
        ))}
        {buckets.map((b, i) => (
          <g key={b.label}>
            <line x1={cx(i)} x2={cx(i)} y1={PT} y2={H - PB} className="ia-grid" />
            <text x={cx(i)} y={H - PB + 14} textAnchor="middle" className="ia-tick">{b.label}</text>
            {b.in > 0 && (
              <rect x={cx(i) - STEP_X * 0.37} y={yv(b.in)} width={STEP_X * 0.74}
                height={yv(0) - yv(b.in)} fill={IN_COLOR} rx="2">
                <title>{`${b.label} ขาเข้า ${b.in}`}</title>
              </rect>
            )}
            {b.out > 0 && (
              <rect x={cx(i) - STEP_X * 0.37} y={yv(0)} width={STEP_X * 0.74}
                height={yv(-b.out) - yv(0)} fill={OUT_COLOR} rx="2">
                <title>{`${b.label} ขาออก ${b.out}`}</title>
              </rect>
            )}
          </g>
        ))}
        <text x={W / 2} y={H - 6} textAnchor="middle" className="ia-axis">เวลา (น.)</text>
        <text transform={`translate(10 ${(H - PB) / 2}) rotate(-90)`} textAnchor="middle" className="ia-axis">
          จำนวน (ครั้ง)
        </text>
      </svg>
    </div>
  );
}

/* ---------- หน้าหลัก ---------- */
function BreakdownVehicle() {
  const [location, setLocation] = useState(LOCATIONS[0]);
  const [date, setDate] = useState(toInputStr(new Date()));
  const [page, setPage] = useState(1);

  // TODO: เรียก API ใหม่เมื่อ location / date เปลี่ยน แล้วแทน EVENTS ด้วยข้อมูลจริง

  const events = useMemo(
    () =>
      EVENTS.filter(
        (e) => e.date === date && (location === "All Points" || e.place === location)
      ).sort((a, b) => b.time.localeCompare(a.time)),
    [location, date]
  );

  const totalIn = events.filter((e) => e.dir === "in").length;
  const totalOut = events.length - totalIn;

  const buckets = useMemo(() => {
    const arr = Array.from({ length: 24 }, (_, i) => ({
      label: `${String(i + 1).padStart(2, "0")}:00`,
      in: 0,
      out: 0,
    }));
    events.forEach((e) => {
      const h = Number(e.time.slice(0, 2));
      arr[h][e.dir] += 1;
    });
    return arr;
  }, [events]);

  const pages = Math.max(1, Math.ceil(events.length / PAGE_SIZE));
  const cur = Math.min(page, pages);
  const from = (cur - 1) * PAGE_SIZE;
  const rows = events.slice(from, from + PAGE_SIZE);

  const changeLocation = (v) => { setLocation(v); setPage(1); };
  const changeDate = (v) => { if (v) { setDate(v); setPage(1); } };

  return (
    <div className="ia-root fix-function-page-y-auto">
      <style>{css}</style>

      {/* ตัวกรองด้านบน */}
      <section className="ia-panel ia-filterbar">
        <div>
          <span className="ia-flabel">LOCATION POINT</span>
          <div className="ia-select">
            <span className="ia-pin">⌖</span>
            <select value={location} onChange={(e) => changeLocation(e.target.value)}>
              {LOCATIONS.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
            <span className="ia-chev">⌄</span>
          </div>
        </div>
        <div>
          <span className="ia-flabel">TIMEFRAME</span>
          <div className="ia-select">
            <span className="ia-pin">▦</span>
            <span className="ia-datetext">{formatThaiDate(date)}</span>
            <input
              type="date"
              value={date}
              max={toInputStr(new Date())}
              onChange={(e) => changeDate(e.target.value)}
              onClick={(e) => e.target.showPicker?.()}
              aria-label="เลือกวันที่"
            />
            <span className="ia-chev">⌄</span>
          </div>
        </div>
      </section>

      {/* สรุปจำนวนรวม */}
      <section className="ia-panel pd-total">
        <span className="pd-total-ico">⚠</span>
        <div>
          <small>จำนวนคนบนท้องถนนทั้งหมด</small>
          <strong>{events.length}</strong>
        </div>
        <div className="pd-total-io">
          <div><small className="ia-up">▲ ขาเข้า</small><b className="ia-up">{totalIn}</b></div>
          <div><small className="ia-down">▼ ขาออก</small><b className="ia-down">{totalOut}</b></div>
        </div>
      </section>

      {/* แผนที่ + เหตุการณ์ล่าสุด */}
      <section className="ia-mid">
        <div className="ia-panel ia-map-wrap pd-map-wrap">
          <div className="ia-head">
            <h2>แผนที่ตำแหน่งเหตุการณ์</h2>
            <p>จุดติดตั้งกล้อง ANPR · สุวินทวงศ์ และ สีหบุราณุกิจ</p>
          </div>
          <div className="ia-map">
            {/* TODO: แทนที่ด้วยแผนที่จริง เช่น react-leaflet */}
            {MARKERS.map((m, i) => (
              <div key={i} className="ia-marker" style={{ left: `${m.x}%`, top: `${m.y}%` }}>
                <span />
              </div>
            ))}
            <div className="ia-zoom">
              <button aria-label="ซูมเข้า">+</button>
              <button aria-label="ซูมออก">−</button>
            </div>
          </div>
        </div>

        <div className="ia-panel pd-feed">
          <div className="pd-feed-head"><i /> เหตุการณ์ล่าสุด</div>
          <div className="pd-feed-list">
            {events.slice(0, 3).map((e) => (
              <div key={e.id} className="pd-feed-item">
                <div className="pd-feed-top">
                  <code>{e.id}</code>
                  <span className="pd-chip">คนบนท้องถนน</span>
                </div>
                <strong>คนบนท้องถนน</strong>
                <span>⌖ {e.place}</span>
                <span>◷ {formatNumDate(e.date)} · {e.time} น.</span>
              </div>
            ))}
            {events.length === 0 && <div className="pd-empty">ไม่พบเหตุการณ์</div>}
          </div>
        </div>
      </section>

      {/* กราฟ */}
      <section className="ia-panel pd-chart-wrap">
        <div className="ia-head">
          <h2>รถขาเข้า / ขาออก ตามช่วงเวลา</h2>
          <p>ปริมาณการเกิดเหตุการณ์ · 01:00–24:00</p>
        </div>
        <div className="ia-scroll">
          <DirectionChart buckets={buckets} />
        </div>
        <div className="pd-legend">
          <span><i style={{ background: IN_COLOR }} /> ขาเข้า</span>
          <span><i style={{ background: OUT_COLOR }} /> ขาออก</span>
        </div>
      </section>

      {/* ตาราง */}
      <section className="ia-panel pd-table-wrap">
        <div className="pd-table-head">
          รายการตรวจพบล่าสุด <small>({events.length} รายการ)</small>
        </div>
        <div className="ia-scroll">
          <table className="pd-table">
            <thead>
              <tr><th>จุดติดตั้ง</th><th>ทิศทาง</th><th>เวลา</th><th>วันที่</th></tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td><b>{e.place}</b></td>
                  <td className={e.dir === "in" ? "ia-up" : "ia-down"}>
                    {e.dir === "in" ? "▲ ขาเข้า" : "▼ ขาออก"}
                  </td>
                  <td className="pd-mono">{e.time}</td>
                  <td className="pd-mono">{formatNumDate(e.date)}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={4} className="pd-empty">ไม่พบรายการ</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="pd-pager">
          <small>
            แสดง {events.length ? from + 1 : 0}–{from + rows.length} จาก {events.length}
          </small>
          <div>
            <button disabled={cur <= 1} onClick={() => setPage(cur - 1)}>‹ ก่อนหน้า</button>
            <span>หน้า {cur} / {pages}</span>
            <button className="next" disabled={cur >= pages} onClick={() => setPage(cur + 1)}>ถัดไป ›</button>
          </div>
        </div>
      </section>
    </div>
  );
}

export default BreakdownVehicle;

/* ---------- styles ---------- */
const css = `
@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;500;600;700&display=swap');
.ia-root{--line:#222d57;--muted:#8b95b8;padding:8px;color:#e8ecfa;
  font-family:'Noto Sans Thai',system-ui,sans-serif;font-size:14px;
  background:radial-gradient(1200px 600px at 10% -10%,#16225a55,transparent),#0a0f24}
.ia-root *{box-sizing:border-box}
.ia-panel{background:linear-gradient(180deg,#121b3d,#0f1736);border:1px solid var(--line);border-radius:16px}

/* stats */
.ia-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:14px}
.ia-stat{position:relative;overflow:hidden;padding:16px 20px 14px;border-radius:16px;border:1px solid var(--line);
  background:linear-gradient(180deg,#141c45,#0e1536);transition:opacity .2s}
.ia-stat::after{content:"";position:absolute;right:-30px;top:-30px;width:140px;height:140px;border-radius:50%;
  background:radial-gradient(circle,color-mix(in srgb,var(--c) 20%,transparent),transparent 70%)}
.ia-stat-head{display:flex;align-items:center;gap:10px;font-size:18px;font-weight:700;color:#c9d1ee}
.ia-ico{width:30px;height:30px;display:grid;place-items:center;border-radius:8px;font-size:14px;color:var(--c);
  background:color-mix(in srgb,var(--c) 18%,transparent)}
.ia-stat-num{font-size:30px;font-weight:700;margin:8px 0 4px}
.ia-stat-io{display:flex;gap:22px}
.ia-stat-io small{display:block;font-size:10px;color:var(--muted)}
.ia-stat-io b{font-size:14px}
.ia-up{color:#10d9a0}.ia-down{color:#ff9f43}
.ia-stat-bar{height:2px;margin-top:12px;background:var(--c);border-radius:2px}

/* mid */
.ia-mid{display:grid;grid-template-columns:1.6fr 1fr;gap:14px;margin-bottom:14px}
.ia-head{padding:12px 18px;border-bottom:1px solid var(--line)}
.ia-head h2{margin:0;font-size:15px;font-weight:700}
.ia-head p{margin:2px 0 0;font-size:10px;color:var(--muted)}
.ia-map-wrap{overflow:hidden;display:flex;flex-direction:column;min-height:470px}
.ia-map-wrap .ia-head{border-bottom:1px solid #fff}
.ia-map{position:relative;flex:1;background:#262626;
  background-image:linear-gradient(#ffffff0d 1px,transparent 1px),linear-gradient(90deg,#ffffff0d 1px,transparent 1px);
  background-size:48px 48px}
.ia-marker{position:absolute;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;border:3px solid #1a6b5f;
  display:grid;place-items:center;background:#1a3d3dcc}
.ia-marker span{width:24px;height:24px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#35b6ff;border:2px solid #fff}
.ia-zoom{position:absolute;right:10px;bottom:20px;display:flex;flex-direction:column;border-radius:4px;overflow:hidden}
.ia-zoom button{width:28px;height:28px;border:0;background:#fff;color:#000;font-size:18px;cursor:pointer}
.ia-zoom button+button{border-top:1px solid #ccc}

.ia-side{display:flex;flex-direction:column;gap:6px}
.ia-label{font-size:10px;color:var(--muted)}
.ia-select{position:relative;display:flex;align-items:center;height:42px;padding-left:14px;border-radius:12px;
  border:1px solid var(--line);background:#0d1534}
.ia-select:focus-within{border-color:#4f7cff}
.ia-pin{color:#5aa9ff;margin-right:8px}
.ia-select select{appearance:none;flex:1;height:100%;background:transparent;border:0;outline:0;color:#e8ecfa;
  font:inherit;font-weight:600;font-size:12px;cursor:pointer;padding-right:34px}
.ia-select option{background:#0d1534}
.ia-chev{position:absolute;right:14px;top:7px;color:var(--muted);pointer-events:none}

.ia-risk{flex:1;overflow:hidden;margin-top:8px;background:linear-gradient(180deg,#141a3c,#0f1534)}
.ia-risk-head{display:flex;align-items:center;gap:10px;padding:10px 14px;background:#2a1a33;border-bottom:1px solid var(--line)}
.ia-risk-head h2{margin:0;font-size:20px;font-weight:700;color:#ffd7dc}
.ia-warn{width:30px;height:30px;display:grid;place-items:center;border-radius:6px;background:#e0302f;color:#fff;font-size:18px}
.ia-risk ol{list-style:none;margin:0;padding:12px 18px}
.ia-risk li{display:flex;align-items:center;gap:14px;height:64px}
.ia-rank{width:41px;height:41px;display:grid;place-items:center;border-radius:10px;font-size:20px;font-weight:700;color:#fff}
.ia-risk strong{display:block;font-size:14px}
.ia-risk small{font-size:10px;color:var(--muted)}

/* chart */
.ia-chart-wrap{padding-bottom:12px}
.ia-legend{display:flex;justify-content:center;flex-wrap:wrap;gap:14px;padding:12px 0 0}
.ia-legend button{display:flex;align-items:center;gap:6px;background:none;border:0;cursor:pointer;
  color:#aab3d4;font:inherit;font-size:10px;font-weight:600}
.ia-legend button.off{opacity:.35;text-decoration:line-through}
.ia-legend i{width:14px;height:14px;border:2px solid;border-radius:50%}
.ia-scroll{overflow-x:auto;padding:0 12px}
.ia-chart{position:relative;min-width:720px}
.ia-chart svg{width:100%;height:auto;display:block}
.ia-grid{stroke:#ffffff10;stroke-width:1}
.ia-cursor{stroke:#ffffff40;stroke-dasharray:3 3}
.ia-tick{fill:#8b95b8;font-size:8px}
.ia-axis{fill:#8b95b8;font-size:8px}
.ia-tip{position:absolute;top:8px;transform:translateX(12px);display:flex;flex-direction:column;gap:3px;
  padding:8px 10px;border-radius:8px;background:#0b1120;border:1px solid var(--line);font-size:11px;pointer-events:none;white-space:nowrap}
.ia-tip i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px}

/* top filter bar */
.ia-filterbar{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:16px 16px 14px;margin-bottom:14px;
  background:linear-gradient(90deg,#141c45,#1a1650)}
.ia-flabel{display:block;margin-bottom:8px;font-size:10px;font-weight:700;letter-spacing:.6px;color:#aab3d4}
.ia-datetext{flex:1;font-size:12px;font-weight:600}
.ia-select input[type=date]{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;color-scheme:dark}
@media (max-width:700px){.ia-filterbar{grid-template-columns:1fr}}

@media (max-width:1100px){
  .ia-stats{grid-template-columns:repeat(2,1fr)}
  .ia-mid{grid-template-columns:1fr}
}

/* pedestrian page */
.pd-total{display:flex;align-items:center;gap:14px;padding:14px 20px;margin-bottom:14px}
.pd-total-ico{width:34px;height:34px;display:grid;place-items:center;border-radius:10px;background:#3a3030;color:#f5b82e;font-size:16px}
.pd-total small{display:block;font-size:10px;color:var(--muted)}
.pd-total strong{font-size:28px;line-height:1.1}
.pd-total-io{margin-left:auto;display:flex;gap:36px;text-align:center}
.pd-total-io small{font-size:10px;font-weight:700}
.pd-total-io b{display:block;font-size:22px}
.pd-map-wrap{min-height:320px}
.pd-feed{display:flex;flex-direction:column;overflow:hidden}
.pd-feed-head{display:flex;align-items:center;gap:8px;padding:12px 14px;font-size:13px;font-weight:700;border-bottom:1px solid var(--line)}
.pd-feed-head i{width:7px;height:7px;border-radius:50%;background:#ff4d6d}
.pd-feed-list{padding:8px;display:flex;flex-direction:column;gap:8px}
.pd-feed-item{display:flex;flex-direction:column;gap:3px;padding:10px 12px;border-radius:8px;
  background:#121936;border:1px solid #1d2754;border-left:3px solid #10b981;font-size:10px;color:#aab3d4}
.pd-feed-item strong{font-size:11px;color:#fff}
.pd-feed-top{display:flex;justify-content:space-between;align-items:center}
.pd-feed-top code{font-family:ui-monospace,Menlo,monospace;color:var(--muted)}
.pd-chip{padding:1px 8px;border-radius:4px;font-size:9px;font-weight:700;color:#34d399;background:#0c2f2a;border:1px solid #14504a}
.pd-chart-wrap{margin-bottom:14px;padding-bottom:12px}
.pd-chart{min-width:720px}
.pd-chart svg{width:100%;height:auto;display:block}
.pd-legend{display:flex;justify-content:center;gap:16px;font-size:10px;font-weight:600;color:#aab3d4}
.pd-legend i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px}
.pd-table-wrap{overflow:hidden}
.pd-table-head{padding:14px 18px;font-size:13px;font-weight:700;border-bottom:1px solid var(--line)}
.pd-table-head small{color:var(--muted);font-weight:400}
.pd-table{width:100%;border-collapse:collapse;font-size:11px}
.pd-table th{padding:10px 18px;text-align:left;font-size:9px;font-weight:700;color:var(--muted);border-bottom:1px solid var(--line)}
.pd-table td{padding:0 18px;height:32px;border-bottom:1px solid #1a2350}
.pd-mono{font-family:ui-monospace,Menlo,monospace;color:#c3cbe6}
.pd-empty{padding:24px;text-align:center;color:var(--muted);font-size:11px}
.pd-pager{display:flex;justify-content:space-between;align-items:center;padding:10px 16px}
.pd-pager small{font-size:9px;color:var(--muted)}
.pd-pager>div{display:flex;align-items:center;gap:12px}
.pd-pager span{font-size:10px;font-weight:700}
.pd-pager button{height:28px;padding:0 12px;border-radius:7px;border:1px solid var(--line);background:#0d1534;color:#e8ecfa;
  font:inherit;font-size:10px;font-weight:600;cursor:pointer}
.pd-pager button.next{background:#16345a;border-color:#2a5c94}
.pd-pager button:disabled{opacity:.4;cursor:not-allowed}
@media (max-width:700px){.pd-total{flex-wrap:wrap}.pd-total-io{margin-left:0}}
`;