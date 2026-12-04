import React, { useState, useMemo, useCallback } from "react";
import { Filter } from "@/components/ui/Filter"; // ปรับ path ให้ตรงกับโปรเจกต์

/* ---------- ข้อมูลตัวอย่าง ---------- */
const CATEGORIES = {
  vip: { label: "V.I.P.", color: "#f5b82e", icon: "★" },
  ambulance: { label: "Ambulance", color: "#ff5a6e", icon: "✚" },
  notax: { label: "ยานพาหนะไม่ต่อภาษี", color: "#a78bfa", icon: "▤" },
  green: { label: "Green List", color: "#34d399", icon: "✔" },
  black: { label: "Blacklist", color: "#ff4d6d", icon: "⊘" },
};

const SUMMARY = [
  { key: "vip", total: 8, in: 5, out: 3 },
  { key: "ambulance", total: 8, in: 5, out: 3 },
  { key: "notax", total: 8, in: 6, out: 2 },
  { key: "green", total: 8, in: 5, out: 3 },
  { key: "black", total: 8, in: 5, out: 3 },
];

const EVENTS = [
  { cat: "green", plate: "4พล-6677", type: "รถบรรทุก", dir: "in", date: "05/10", time: "11:04" },
  { cat: "notax", plate: "งง-5566", type: "SUV", dir: "out", date: "05/10", time: "10:33" },
  { cat: "ambulance", plate: "9รท-3344", type: "รถตู้", dir: "in", date: "05/10", time: "9:02" },
  { cat: "vip", plate: "7กบ-8081", type: "รถตู้", dir: "in", date: "05/10", time: "8:31" },
  { cat: "vip", plate: "กข-1234", type: "รถยนต์ส่วนบุคคล", dir: "out", date: "05/10", time: "7:00" },
  { cat: "notax", plate: "5ขจ-7788", type: "รถบรรทุกขนาดเล็ก", dir: "in", date: "04/10", time: "18:41" },
  { cat: "ambulance", plate: "ฮส-7766", type: "รถตู้", dir: "in", date: "04/10", time: "17:10" },
  { cat: "vip", plate: "2มห-9090", type: "รถตู้", dir: "out", date: "04/10", time: "16:39" },
];

const MARKERS = [
  { x: 60, y: 8 },
  { x: 41, y: 76 },
];

const PAGE_SIZE = 8;
const TOTAL_PAGES = 5;

/* ---------- component ย่อย ---------- */
function Select({ icon, value, onChange, options }) {
  return (
    <div className="mv-select">
      <span className="mv-select-icon">{icon}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <span className="mv-chevron">⌄</span>
    </div>
  );
}

function CatBadge({ cat, size = 28 }) {
  const c = CATEGORIES[cat];
  return (
    <span
      className="mv-badge"
      style={{
        width: size,
        height: size,
        color: c.color,
        background: `${c.color}22`,
        borderColor: `${c.color}55`,
      }}
    >
      {c.icon}
    </span>
  );
}

/* ---------- หน้าหลัก ---------- */
function MonitorVehicle() {
  // ค่าจาก <Filter /> : { plate, location[], vehicleType[], color[], startDate, endDate }
  const [filters, setFilters] = useState({ plate: "" });
  const [category, setCategory] = useState("ทุกหมวด");
  const [page, setPage] = useState(1);

  const handleSearch = useCallback((payload) => {
    setFilters(payload);
    setPage(1);
    // TODO: เรียก API ด้วย payload แล้ว setEvents(...)
  }, []);

  const categoryOptions = ["ทุกหมวด", ...Object.values(CATEGORIES).map((c) => c.label)];

  const rows = useMemo(() => {
    const plate = (filters.plate || "").trim();
    return EVENTS.filter((e) => {
      const okCat = category === "ทุกหมวด" || CATEGORIES[e.cat].label === category;
      const okPlate = !plate || e.plate.includes(plate);
      return okCat && okPlate;
    }).slice(0, PAGE_SIZE);
  }, [filters, category]);

  return (
    <div className="mv-root">
      <style>{css}</style>

      {/* หัวข้อ */}
      <header className="mv-header">
        <div className="mv-eye">◉</div>
        <h1>ปริมาณยานพาหนะเฝ้าระวัง</h1>
      </header>

      {/* ตัวกรอง */}
      <section className="mv-filter">
        <Filter type="monitor" dark onSearch={handleSearch} />
      </section>

      {/* การ์ดสรุป */}
      <section className="mv-cards">
        {SUMMARY.map((s) => {
          const c = CATEGORIES[s.key];
          return (
            <div
              key={s.key}
              className="mv-card"
              style={{ "--accent": c.color }}
              onClick={() => setCategory(c.label)}
            >
              <div className="mv-card-top">
                <CatBadge cat={s.key} />
                <span className="mv-card-title">{c.label}</span>
              </div>
              <div className="mv-card-count">
                {s.total} <small>คัน</small>
              </div>
              <div className="mv-card-foot">
                <span>
                  ขาเข้า <b style={{ color: c.color }}>{s.in}</b>
                </span>
                <span>
                  ขาออก <b style={{ color: c.color }}>{s.out}</b>
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {/* แผนที่ + ตาราง */}
      <section className="mv-main">
        <div className="mv-panel mv-map-wrap">
          <div className="mv-panel-head">
            <h2>แผนที่จุดติดตั้งกล้อง</h2>
            <span className="mv-online">
              <i /> ออนไลน์
            </span>
          </div>
          <div className="mv-map">
            {/*
              TODO: แทนที่ด้วยแผนที่จริง เช่น react-leaflet
              <MapContainer center={[13.75, 100.5]} zoom={12}> ... </MapContainer>
            */}
            {MARKERS.map((m, i) => (
              <div key={i} className="mv-marker" style={{ left: `${m.x}%`, top: `${m.y}%` }}>
                <span />
              </div>
            ))}
            <div className="mv-zoom">
              <button aria-label="ซูมเข้า">+</button>
              <button aria-label="ซูมออก">−</button>
            </div>
          </div>
        </div>

        <div className="mv-panel mv-table-wrap">
          <div className="mv-panel-head">
            <h2>
              รายการตรวจพบล่าสุด <small>40 รายการ</small>
            </h2>
            <Select icon="☰" value={category} onChange={setCategory} options={categoryOptions} />
          </div>

          <div className="mv-table">
            <div className="mv-tr mv-th">
              <span>EVENT</span>
              <span>ทะเบียน</span>
              <span>ประเภท</span>
              <span>ทิศทาง</span>
              <span>วันที่</span>
              <span>เวลา</span>
            </div>
            <div className="mv-tbody">
              {rows.map((r, i) => {
                const c = CATEGORIES[r.cat];
                const isIn = r.dir === "in";
                return (
                  <div className="mv-tr" key={i}>
                    <span className="mv-event" style={{ color: c.color }}>
                      <CatBadge cat={r.cat} size={24} />
                      {c.label}
                    </span>
                    <b>{r.plate}</b>
                    <span>{r.type}</span>
                    <span className={isIn ? "mv-in" : "mv-out"}>
                      {isIn ? "▲ ขาเข้า" : "▼ ขาออก"}
                    </span>
                    <span className="mv-mono">{r.date}</span>
                    <span className="mv-mono">{r.time} น.</span>
                  </div>
                );
              })}
              {rows.length === 0 && <div className="mv-empty">ไม่พบรายการที่ตรงกับตัวกรอง</div>}
            </div>
          </div>

          <div className="mv-pager">
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              ‹ ก่อนหน้า
            </button>
            <span>
              หน้า {page} / {TOTAL_PAGES}
            </span>
            <button disabled={page >= TOTAL_PAGES} onClick={() => setPage((p) => p + 1)}>
              ถัดไป ›
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export default MonitorVehicle;

/* ---------- styles ---------- */
const css = `
@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;500;600;700&display=swap');
.mv-root{--bg:#0a0f24;--panel:#0f1736;--panel2:#121b3d;--line:#222d57;--text:#e8ecfa;--muted:#8b95b8;
  min-height:100vh;padding:16px 18px 24px;box-sizing:border-box;color:var(--text);
  font-family:'Noto Sans Thai',system-ui,sans-serif;font-size:14px;
  background:radial-gradient(1200px 600px at 10% -10%,#16225a55,transparent),var(--bg)}
.mv-root *{box-sizing:border-box}
.mv-header{display:flex;align-items:center;gap:12px;margin-bottom:16px}
.mv-header h1{margin:0;font-size:18px;font-weight:700;background:#2c5fd6;padding:0 6px;border-radius:2px}
.mv-eye{width:40px;height:40px;display:grid;place-items:center;border-radius:12px;background:#12204f;
  border:1px solid var(--line);color:#5aa9ff}
.mv-panel{background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:16px}

/* filters */
.mv-filter{margin-bottom:16px}
.mv-select{height:44px;width:100%;border-radius:10px;border:1px solid var(--line);background:#0d1534;color:var(--text)}
.mv-select:focus-within{border-color:#4f7cff;box-shadow:0 0 0 2px #4f7cff33}
.mv-select{position:relative;display:flex;align-items:center;padding-left:12px}
.mv-select-icon{color:#5aa9ff;margin-right:8px;font-size:13px}
.mv-select select{appearance:none;background:transparent;border:0;outline:0;color:var(--text);font:inherit;font-weight:600;
  flex:1;height:100%;padding-right:30px;cursor:pointer}
.mv-select option{background:#0d1534}
.mv-chevron{position:absolute;right:12px;top:6px;pointer-events:none;color:var(--muted)}

/* cards */
.mv-cards{display:grid;grid-template-columns:repeat(5,1fr);gap:14px;margin-bottom:16px}
.mv-card{position:relative;overflow:hidden;cursor:pointer;padding:16px 18px 12px;border-radius:14px;
  background:linear-gradient(180deg,#121a3f,#0e1536);border:1px solid color-mix(in srgb,var(--accent) 45%,#222d57);
  border-left:3px solid var(--accent);transition:transform .15s}
.mv-card:hover{transform:translateY(-2px)}
.mv-card::after{content:"";position:absolute;right:-30px;top:-30px;width:130px;height:130px;border-radius:50%;
  background:radial-gradient(circle,color-mix(in srgb,var(--accent) 22%,transparent),transparent 70%)}
.mv-card-top{display:flex;align-items:center;gap:12px}
.mv-card-title{font-size:19px;color:#b9c1de}
.mv-card-count{font-size:26px;font-weight:700;margin:10px 0 12px}
.mv-card-count small{font-size:11px;font-weight:400;color:var(--muted)}
.mv-card-foot{display:flex;justify-content:space-between;border-top:1px solid #1d2754;padding-top:9px;font-size:11px;color:#aab3d4}
.mv-card-foot b{font-size:12px;margin-left:3px}
.mv-badge{display:inline-grid;place-items:center;border:1px solid;border-radius:8px;font-size:13px;flex:none}

/* main */
.mv-main{display:grid;grid-template-columns:1.07fr 1fr;gap:14px}
.mv-panel-head{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;min-height:50px;border-bottom:1px solid #fff}
.mv-table-wrap .mv-panel-head{border-bottom:1px solid var(--line)}
.mv-panel-head h2{margin:0;font-size:15px;font-weight:700}
.mv-panel-head h2 small{font-size:11px;font-weight:400;color:var(--muted);margin-left:8px}
.mv-online{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:#34d399;
  padding:4px 10px;border-radius:999px;background:#0c2a2f;border:1px solid #14504a}
.mv-online i{width:7px;height:7px;border-radius:50%;background:#34d399}
.mv-map-wrap{overflow:hidden}
.mv-map{position:relative;height:calc(100% - 50px);min-height:430px;background:#262626;
  background-image:linear-gradient(#ffffff0a 1px,transparent 1px),linear-gradient(90deg,#ffffff0a 1px,transparent 1px);
  background-size:48px 48px}
.mv-marker{position:absolute;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;
  border:3px solid #1a6b5f;display:grid;place-items:center;background:#1a3d3dcc}
.mv-marker span{width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#35b6ff;border:2px solid #fff}
.mv-zoom{position:absolute;right:10px;bottom:34px;display:flex;flex-direction:column;border-radius:4px;overflow:hidden}
.mv-zoom button{width:30px;height:30px;border:0;background:#fff;color:#000;font-size:20px;cursor:pointer}
.mv-zoom button+button{border-top:1px solid #ccc}

/* table */
.mv-table-wrap .mv-select{width:auto;height:34px;min-width:120px}
.mv-table-wrap .mv-select select{font-size:12px}
.mv-tr{display:grid;grid-template-columns:1.9fr 1fr 1.25fr .9fr .6fr .7fr;align-items:center;gap:8px;padding:0 16px;height:41px;
  font-size:12px;border-bottom:1px solid #1a2350}
.mv-th{height:32px;font-size:10px;font-weight:700;color:#9aa4c8;background:#0b1230;letter-spacing:.3px}
.mv-event{display:flex;align-items:center;gap:10px;font-weight:600}
.mv-in{color:#34d399;font-weight:600}
.mv-out{color:#ff7a45;font-weight:600}
.mv-mono{font-family:ui-monospace,Menlo,monospace;color:#c3cbe6}
.mv-empty{padding:40px;text-align:center;color:var(--muted)}
.mv-pager{display:flex;align-items:center;justify-content:space-between;padding:10px 16px}
.mv-pager span{font-size:12px;font-weight:600}
.mv-pager button{height:34px;padding:0 16px;border-radius:8px;border:1px solid var(--line);background:#0d1534;color:var(--text);
  font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.mv-pager button:disabled{opacity:.4;cursor:not-allowed}

@media (max-width:1100px){
  .mv-cards{grid-template-columns:repeat(2,1fr)}
  .mv-main{grid-template-columns:1fr}
  .mv-table{overflow-x:auto}.mv-tr{min-width:640px}
}
`;