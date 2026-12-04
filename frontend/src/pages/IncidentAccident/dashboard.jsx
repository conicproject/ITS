// src/pages/IncidentAccident/dashboard.jsx
import React, { useState, useMemo } from "react";

/* ---------- ข้อมูลตัวอย่าง (เปลี่ยนเป็นข้อมูลจาก API) ---------- */
const TYPES = [
  { key: "accident", label: "อุบัติเหตุ", color: "#f5a524", icon: "⚠", total: 66, in: 32, out: 34 },
  { key: "fall", label: "ของตกหล่น", color: "#f43f5e", icon: "▣", total: 27, in: 8, out: 19 },
  { key: "person", label: "คนบนท้องถนน", color: "#10b981", icon: "🚶", total: 28, in: 16, out: 12 },
  { key: "broken", label: "ยานพาหนะเสีย", color: "#eab308", icon: "🔧", total: 52, in: 30, out: 22 },
];

const HOURLY = {
  accident: [0, 0, 4, 0, 4, 1, 0, 1, 2, 2, 7, 7, 4, 2, 2, 5, 3, 5, 2, 2, 1, 6, 0, 6],
  fall: [0, 1, 2, 0, 0, 0, 0, 1, 1, 0, 0, 2, 0, 2, 0, 2, 3, 1, 3, 1, 0, 2, 1, 5],
  person: [0, 0, 0, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3, 0, 2, 1, 2, 0, 0, 0, 2, 0, 2, 3],
  broken: [0, 0, 2, 0, 3, 3, 0, 1, 2, 2, 2, 4, 2, 2, 4, 2, 3, 1, 2, 9, 0, 0, 1, 5],
};

const HOTSPOTS = [
  { name: "สุวินทวงศ์", count: 104 },
  { name: "สีหบุราณุกิจ", count: 69 },
  null,
  null,
  null,
];

const MARKERS = [
  { x: 30, y: 25 },
  { x: 62, y: 60 },
];

const RANK_COLORS = ["#dc2f2f", "#c2384f", "#7a2a4a", "#6b2845", "#5f2742"];

/* ---------- กราฟเส้นแบบ SVG (ไม่ต้องติดตั้งไลบรารี) ---------- */
const W = 1000, H = 260, PL = 44, PR = 16, PT = 12, PB = 34, YMAX = 9;
const px = (i) => PL + (i * (W - PL - PR)) / 23;
const py = (v) => PT + (1 - v / YMAX) * (H - PT - PB);

function smoothPath(values) {
  const pts = values.map((v, i) => [px(i), py(v)]);
  const base = py(0);
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const c1y = Math.min(p1[1] + (p2[1] - p0[1]) / 6, base);
    const c2y = Math.min(p2[1] - (p3[1] - p1[1]) / 6, base);
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${c1y} ${p2[0] - (p3[0] - p1[0]) / 6},${c2y} ${p2[0]},${p2[1]}`;
  }
  return d;
}

function HourlyChart({ series }) {
  const [hover, setHover] = useState(null);
  const hours = Array.from({ length: 24 }, (_, i) => `${String(i + 1).padStart(2, "0")}:00`);

  return (
    <div className="ia-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="กราฟจำนวนเหตุการณ์รายชั่วโมง">
        {Array.from({ length: YMAX + 1 }, (_, v) => (
          <g key={v}>
            <line x1={PL} x2={W - PR} y1={py(v)} y2={py(v)} className="ia-grid" />
            <text x={PL - 10} y={py(v) + 3} textAnchor="end" className="ia-tick">{v}</text>
          </g>
        ))}
        {hours.map((h, i) => (
          <g key={h}>
            <line x1={px(i)} x2={px(i)} y1={PT} y2={H - PB} className="ia-grid" />
            <text x={px(i)} y={H - PB + 14} textAnchor="middle" className="ia-tick">{h}</text>
          </g>
        ))}
        <text x={W / 2} y={H - 4} textAnchor="middle" className="ia-axis">เวลา (น.)</text>
        <text transform={`translate(10 ${H / 2}) rotate(-90)`} textAnchor="middle" className="ia-axis">
          จำนวนเหตุการณ์ (ครั้ง)
        </text>

        {hover !== null && (
          <line x1={px(hover)} x2={px(hover)} y1={PT} y2={H - PB} className="ia-cursor" />
        )}

        {series.map((s) => (
          <g key={s.key}>
            <path d={smoothPath(HOURLY[s.key])} fill="none" stroke={s.color} strokeWidth="2" />
            {HOURLY[s.key].map((v, i) => (
              <circle key={i} cx={px(i)} cy={py(v)} r={hover === i ? 4.5 : 3}
                fill="#0d1330" stroke={s.color} strokeWidth="1.6" />
            ))}
          </g>
        ))}

        {hours.map((h, i) => (
          <rect key={h} x={px(i) - 20} y={PT} width="40" height={H - PT - PB} fill="transparent"
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
      </svg>

      {hover !== null && (
        <div className="ia-tip" style={{ left: `${(px(hover) / W) * 100}%` }}>
          <b>{hours[hover]}</b>
          {series.map((s) => (
            <span key={s.key}>
              <i style={{ background: s.color }} /> {s.label}: {HOURLY[s.key][hover]}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- หน้าหลัก ---------- */
function IncidentAccidentDashboard() {
  const [eventType, setEventType] = useState("all");
  const [hidden, setHidden] = useState([]); // series ที่ปิดจาก legend

  const visible = useMemo(
    () =>
      TYPES.filter(
        (t) => (eventType === "all" || t.key === eventType) && !hidden.includes(t.key)
      ),
    [eventType, hidden]
  );

  const toggleSeries = (key) =>
    setHidden((h) => (h.includes(key) ? h.filter((k) => k !== key) : [...h, key]));

  return (
    <div className="fix-function-page-y-auto ia-root">
      <style>{css}</style>

      {/* การ์ดสรุป */}
      <section className="ia-stats">
        {TYPES.map((t) => (
          <div
            key={t.key}
            className="ia-stat"
            style={{ "--c": t.color, opacity: eventType === "all" || eventType === t.key ? 1 : 0.45 }}
          >
            <div className="ia-stat-head">
              <span className="ia-ico">{t.icon}</span>
              <span>{t.label}</span>
            </div>
            <div className="ia-stat-num">{t.total}</div>
            <div className="ia-stat-io">
              <div><small>ขาเข้า</small><b className="ia-up">▲ {t.in}</b></div>
              <div><small>ขาออก</small><b className="ia-down">▼ {t.out}</b></div>
            </div>
            <div className="ia-stat-bar" />
          </div>
        ))}
      </section>

      {/* แผนที่ + จุดเสี่ยง */}
      <section className="ia-mid">
        <div className="ia-panel ia-map-wrap">
          <div className="ia-head">
            <h2>แผนที่ตำแหน่งเหตุการณ์</h2>
            <p>จุดติดตั้งกล้อง</p>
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

        <div className="ia-side">
          <label className="ia-label" htmlFor="ia-type">ประเภทเหตุการณ์</label>
          <div className="ia-select">
            <span className="ia-pin">⌖</span>
            <select id="ia-type" value={eventType} onChange={(e) => setEventType(e.target.value)}>
              <option value="all">ทั้งหมด</option>
              {TYPES.map((t) => (
                <option key={t.key} value={t.key}>{t.label}</option>
              ))}
            </select>
            <span className="ia-chev">⌄</span>
          </div>

          <div className="ia-panel ia-risk">
            <div className="ia-risk-head">
              <span className="ia-warn">⚠</span>
              <h2>จุดเสี่ยง</h2>
            </div>
            <ol>
              {HOTSPOTS.map((h, i) => (
                <li key={i}>
                  <span className="ia-rank" style={{ background: RANK_COLORS[i] }}>{i + 1}</span>
                  <div>
                    <strong>{h ? h.name : "-"}</strong>
                    <small>▥ ความถี่ : {h ? `${h.count} ครั้ง` : "-"}</small>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* กราฟรายชั่วโมง */}
      <section className="ia-panel ia-chart-wrap">
        <div className="ia-head">
          <h2>จำนวนเหตุการณ์รายชั่วโมง</h2>
          <p>แยกตามประเภทเหตุการณ์ · 01:00–24:00</p>
        </div>
        <div className="ia-legend">
          {TYPES.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => toggleSeries(t.key)}
              className={hidden.includes(t.key) ? "off" : ""}
            >
              <i style={{ borderColor: t.color }} /> {t.label}
            </button>
          ))}
        </div>
        <div className="ia-scroll">
          <HourlyChart series={visible} />
        </div>
      </section>
    </div>
  );
}
export default IncidentAccidentDashboard;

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

@media (max-width:1100px){
  .ia-stats{grid-template-columns:repeat(2,1fr)}
  .ia-mid{grid-template-columns:1fr}
}
`;