// frontend/src/pages/Overview/function/installation-point.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";

/* ───────────── config ───────────── */
const TYPES = [
  { key: "car", label: "รถยนต์ส่วนตัว", color: "#38bdf8" },
  { key: "motorcycle", label: "รถจักรยานยนต์", color: "#fbbf24" },
  { key: "truck", label: "รถบรรทุก", color: "#a78bfa" },
  { key: "bus", label: "รถโดยสาร", color: "#f472b6" },
  { key: "other", label: "อื่นๆ", color: "#94a3b8" },
];
const REFRESH_MS = 60 * 1000; // ความถี่รีเฟรชอัตโนมัติ (เฉพาะดูวันนี้)
const LIVE_MIN_MINUTES = 10; // ชั่วโมงปัจจุบันต้องมีข้อมูลอย่างน้อยกี่นาที ถึงจะแสดงจุดประมาณการบนกราฟ (น้อยกว่านี้ตัวเลขแกว่งเกินไป)
const IN_COLOR = "#10b981";
const OUT_COLOR = "#f97316";

// TODO: ดึงรายการจุดติดตั้งจาก API (ตอนนี้เป็นข้อมูลตัวอย่าง)
const CHECKPOINTS = [
  { id: 1, name: "ซ.สีหบุรานุกิจ 4", road: "ถนนสิทธิบุรานุกิจ" },
  { id: 2, name: "หน้าบิ๊กซีสุวินทวงศ์", road: "ถนนสุวินทวงศ์" },
];

/* ───────────── helpers ───────────── */
const pad = (n) => String(n).padStart(2, "0");
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const sumTypes = (o = {}) => TYPES.reduce((s, t) => s + (o[t.key] || 0), 0);
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const thDate = (d) =>
  d.toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" });
const hourLabel = (h) => `${pad(h)}:00-${pad(h + 1)}:00`;

function niceScale(raw, parts = 5) {
  const r = Math.max(1, raw);
  const mag = Math.pow(10, Math.floor(Math.log10(r / parts)));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s * parts >= r);
  const top = Math.ceil(r / step) * step;
  return { top, ticks: Array.from({ length: top / step + 1 }, (_, i) => i * step) };
}

// เส้นโค้งเรียบ (Catmull-Rom → Bezier)
function smooth(pts) {
  return pts.reduce((d, p, i, a) => {
    if (i === 0) return `M${p[0]},${p[1]}`;
    const p0 = a[i - 2] || a[i - 1], p1 = a[i - 1], p3 = a[i + 1] || p;
    const c1 = [p1[0] + (p[0] - p0[0]) / 6, p1[1] + (p[1] - p0[1]) / 6];
    const c2 = [p[0] - (p3[0] - p1[0]) / 6, p[1] - (p3[1] - p1[1]) / 6];
    return `${d} C${c1} ${c2} ${p}`;
  }, "");
}

/* ───────────── data layer ─────────────
 * GET {API_URL}?checkpoint_id=1&date=YYYY-MM-DD
 * backend (RecordReportService.get_hourly_report) อ่านจากตาราง records (สรุปทุก 5 นาที)
 * และ fallback ไป vehicle_pass เมื่อ records ของวันนั้นไม่ครบ
 * response: { source: "records" | "vehicle_pass",
 *             hourly: [ { in: {car,motorcycle,truck,bus,other}, out: {...} } | null, ... ] }  // ยาว 24, ชั่วโมงที่ยังไม่ถึง = null
 */
// TODO: ให้ตรงกับ route จริงของ backend (ถ้าแอปมี axios instance / base URL / token ให้เปลี่ยน fetch ด้านล่างเป็นตัวนั้น)
const API_URL = "/api/reports/traffic/hourly";
// route นี้ป้องกันด้วย get_current_user (Bearer token) เหมือน /reports/traffic/pdf
// ⚠️ TOKEN_KEY ต้องตรงกับ key ที่โค้ด login เก็บ token ไว้ใน localStorage (login คืน {"token": ...})
const TOKEN_KEY = "token";
const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
const authHeaders = () => { const t = getToken(); return t ? { Authorization: `Bearer ${t}` } : {}; };

async function fetchReport({ checkpointId, date, signal }) {
  const res = await fetch(`${API_URL}?checkpoint_id=${checkpointId}&date=${ymd(date)}`, {
    signal,
    headers: authHeaders(),
  });
  // backend ออก token ใหม่ทุกครั้งที่เรียกสำเร็จ (นับอายุใหม่ 1 ชม.) เก็บทับไว้ ไม่งั้น token เดิมจะหมดอายุทั้งที่ยังใช้งานอยู่
  const fresh = res.headers.get("X-New-Token");
  if (fresh) { try { localStorage.setItem(TOKEN_KEY, fresh); } catch { /* ไม่มี storage ก็ข้าม */ } }
  if (res.status === 401) throw new Error("HTTP 401 — token ไม่ถูกต้องหรือหมดอายุ ลองล็อกอินใหม่");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data?.hourly) || data.hourly.length !== 24) throw new Error("รูปแบบข้อมูลไม่ถูกต้อง");
  return data;
}

/* ───────────── Export PDF = พิมพ์หน้านี้ ─────────────
 * คัดลอกเฉพาะส่วนรายงานไปใส่ iframe ที่ซ่อนไว้ แล้วสั่งพิมพ์ (เลือก "บันทึกเป็น PDF" ในหน้าต่างพิมพ์)
 * ใช้ iframe เพื่อไม่ให้ sidebar/เมนูของแอปติดไปด้วย และไม่ติดปัญหา layout ที่ scroll อยู่ข้างใน */
const PRINT_CSS = `
@page{size:A4;margin:0}
html,body{margin:0;background:#0b1024}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
.ip{min-height:0!important;padding:10mm!important;background:#0b1024!important}
.ip-filter{display:none!important}
.ip-card{break-inside:avoid}
.ip-tw{max-height:none!important;overflow:visible!important}
.ip-tw thead th,.ip-tw tfoot td{position:static!important}
.ip-stats{grid-template-columns:repeat(4,1fr)!important}
.ip-sum{grid-template-columns:minmax(0,1.4fr) minmax(0,1fr)!important}
.ip th,.ip td{padding:6px 12px!important}
`;

function printPage(node, title) {
  if (!node) return;
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(iframe);

  const oldTitle = document.title;
  const heads = [...document.querySelectorAll('link[rel="stylesheet"], style')]
    .map((n) => n.outerHTML).join(""); // ใช้ฟอนต์/สไตล์เดียวกับหน้าจอ
  const doc = iframe.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html lang="th"><head><meta charset="utf-8">${heads}<style>${PRINT_CSS}</style></head><body>${node.outerHTML}</body></html>`);
  doc.close();
  doc.title = title;
  document.title = title; // ชื่อไฟล์ PDF เริ่มต้นมาจาก title

  const cleanup = () => { document.title = oldTitle; iframe.remove(); };
  iframe.contentWindow.onafterprint = cleanup;
  setTimeout(() => {               // รอให้ stylesheet/ฟอนต์โหลดก่อนพิมพ์
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  }, 500);
}

/* ───────────── charts (SVG ล้วน ไม่พึ่งไลบรารี) ───────────── */
function LineChart({ series }) {
  const W = 1000, H = 300, L = 44, R = 16, T = 12, B = 28;
  const raw = Math.max(1, ...series.flatMap((s) => [...s.values.filter((v) => v != null), ...(s.live ? [s.live.y] : [])]));
  const { top, ticks } = niceScale(raw);
  const x = (h) => L + (h / 23) * (W - L - R); // h เป็นทศนิยมได้ (เช่น 10.58 = 10:35)
  const y = (v) => T + (1 - v / top) * (H - T - B);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="ip-svg" role="img" aria-label="ปริมาณยานพาหนะรายชั่วโมง">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="ip-grid" />
          <text x={L - 8} y={y(t) + 4} textAnchor="end" className="ip-tick">{t}</text>
        </g>
      ))}
      {Array.from({ length: 12 }, (_, i) => i * 2).map((h) => (
        <text key={h} x={x(h)} y={H - 8} textAnchor="middle" className="ip-tick">{pad(h)}:00</text>
      ))}
      {series.map((s) => {
        const pts = s.values.map((v, h) => (v == null ? null : [x(h), y(v)])).filter(Boolean);
        const livePt = s.live ? [x(s.live.x), y(s.live.y)] : null;
        if (!pts.length && !livePt) return null;
        const line = pts.length ? smooth(pts) : "";
        return (
          <g key={s.name}>
            {pts.length > 0 && (
              <>
                <path d={`${line} L${pts[pts.length - 1][0]},${y(0)} L${pts[0][0]},${y(0)} Z`} fill={s.color} fillOpacity="0.12" />
                <path d={line} fill="none" stroke={s.color} strokeWidth="2.5" />
                {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="4" fill={s.color} />)}
              </>
            )}
            {livePt && (
              <>
                {pts.length > 0 && (
                  <>
                    <path d={`M${pts[pts.length - 1]} L${livePt} L${livePt[0]},${y(0)} L${pts[pts.length - 1][0]},${y(0)} Z`} fill={s.color} fillOpacity="0.12" />
                    <path d={`M${pts[pts.length - 1]} L${livePt}`} fill="none" stroke={s.color} strokeWidth="2.5" />
                  </>
                )}
                <circle cx={livePt[0]} cy={livePt[1]} r="5" fill="#0b1024" stroke={s.color} strokeWidth="2.5" />
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function Donut({ rows, total }) {
  const r = 70, C = 2 * Math.PI * r;
  let acc = 0;
  return (
    <svg viewBox="0 0 200 200" className="ip-donut" role="img" aria-label="สัดส่วนประเภทยานพาหนะ">
      <circle cx="100" cy="100" r={r} fill="none" stroke="rgba(148,163,184,.15)" strokeWidth="28" />
      {rows.map((t) => {
        const len = total ? (t.total / total) * C : 0;
        const el = (
          <circle key={t.key} cx="100" cy="100" r={r} fill="none" stroke={t.color} strokeWidth="28"
            strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-acc} transform="rotate(-90 100 100)">
            <title>{`${t.label}: ${fmt(t.total)} คัน`}</title>
          </circle>
        );
        acc += len;
        return el;
      })}
    </svg>
  );
}

function GroupedBars({ rows }) {
  const W = 1000, L = 120, R = 24, T = 8, rowH = 56, H = T + rows.length * rowH + 30;
  const { top, ticks } = niceScale(Math.max(1, ...rows.flatMap((t) => [t.in, t.out])), 4);
  const x = (v) => L + (v / top) * (W - L - R);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="ip-svg" role="img" aria-label="เปรียบเทียบขาเข้า ขาออก ตามประเภท">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={T} y2={H - 24} className="ip-grid" />
          <text x={x(t)} y={H - 8} textAnchor="middle" className="ip-tick">{t}</text>
        </g>
      ))}
      {rows.map((t, i) => (
        <g key={t.key}>
          <text x={L - 10} y={T + i * rowH + rowH / 2 + 4} textAnchor="end" className="ip-tick ip-tick-lg">{t.label}</text>
          <rect x={L} y={T + i * rowH + 8} width={Math.max(0, x(t.in) - L)} height="14" rx="3" fill="#0f9d75" />
          <rect x={L} y={T + i * rowH + 24} width={Math.max(0, x(t.out) - L)} height="14" rx="3" fill="#d9631c" />
        </g>
      ))}
    </svg>
  );
}

const Seg = ({ value, onChange, options }) => (
  <div className="ip-seg">
    {options.map((o) => (
      <button key={o.v} type="button" disabled={o.disabled} title={o.disabled ? "ยังไม่เปิดใช้งาน" : undefined}
        className={value === o.v ? "on" : ""} onClick={() => onChange(o.v)}>{o.t}</button>
    ))}
  </div>
);

const Badge = ({ n }) => <span className="ip-badge">{n}</span>;

/* ───────────── page ───────────── */
const InstallationPoint = () => {
  const today = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }, []);
  const [cpId, setCpId] = useState(CHECKPOINTS[0].id);
  const [period, setPeriod] = useState("day"); // เปิดใช้เฉพาะรายวันก่อน
  const [date, setDate] = useState(today);
  const [mode, setMode] = useState("both");
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const rootRef = useRef(null);

  const cp = CHECKPOINTS.find((c) => c.id === cpId);
  const isToday = sameDay(date, today);

  const [updatedAt, setUpdatedAt] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    let cancelled = false;
    const load = (silent) => {
      if (!silent) { setLoading(true); setError(""); }
      fetchReport({ checkpointId: cpId, date, signal: ctrl.signal })
        .then((r) => { if (!cancelled) { setReport(r); setUpdatedAt(new Date()); setError(""); } })
        .catch((e) => {
          if (cancelled || e.name === "AbortError" || silent) return; // รีเฟรชเงียบ ๆ พลาด -> คงข้อมูลเดิมไว้
          setReport(null);
          setError(`โหลดข้อมูลไม่สำเร็จ (${e.message})`);
        })
        .finally(() => { if (!cancelled && !silent) setLoading(false); });
    };
    load(false);
    // ดูข้อมูลของวันนี้: รีเฟรชเงียบ ๆ ทุก REFRESH_MS
    const timer = sameDay(date, new Date()) ? setInterval(() => load(true), REFRESH_MS) : null;
    return () => { cancelled = true; ctrl.abort(); if (timer) clearInterval(timer); };
  }, [cpId, date]);

  const shiftDay = (n) => setDate((d) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; });

  /* ── ค่าที่คำนวณจาก hourly ทั้งหมด ── */
  const hours = useMemo(
    () => (report?.hourly || Array(24).fill(null)).map((h, i) =>
      h ? { h: i, in: sumTypes(h.in), out: sumTypes(h.out), raw: h } : null),
    [report]
  );
  const totalIn = hours.reduce((s, x) => s + (x ? x.in : 0), 0);
  const totalOut = hours.reduce((s, x) => s + (x ? x.out : 0), 0);
  const total = totalIn + totalOut;
  const pct = (v, of) => (of ? ((v / of) * 100).toFixed(2) : "0.00");
  const peak = hours.reduce((b, x) => (x && (!b || x.in + x.out > b.in + b.out) ? x : b), null);

  // ชั่วโมงปัจจุบัน (ดูวันนี้): ยังนับไม่ครบ จึงไม่ใส่ในเส้นทึบ (กันกราฟตกลงมาเหมือนปริมาณหายไป)
  // แต่ต่อเส้นประไปถึงเวลาที่ข้อมูลอัปเดตล่าสุด โดยปรับยอดที่นับได้เป็นอัตราต่อชั่วโมง (ประมาณการ)
  // covered = นาทีที่ข้อมูลครอบคลุมในชั่วโมงนี้ (records เขียนทีละ 5 นาที จึงปัดลงเป็นช่วงละ 5)
  const live = (() => {
    if (!isToday || !updatedAt) return null;
    const h = updatedAt.getHours();
    const cur = hours[h];
    if (!cur) return null;
    const covered = Math.floor(updatedAt.getMinutes() / 5) * 5;
    return { h, covered, in: cur.in, out: cur.out, ok: covered >= LIVE_MIN_MINUTES };
  })();
  const liveSeries = (v) => (live && live.ok
    ? { x: live.h + live.covered / 60, y: (v * 60) / live.covered } : null);

  const typeRows = TYPES.map((t) => {
    const i = hours.reduce((s, x) => s + (x ? x.raw.in[t.key] || 0 : 0), 0);
    const o = hours.reduce((s, x) => s + (x ? x.raw.out[t.key] || 0 : 0), 0);
    return { ...t, in: i, out: o, total: i + o };
  });

  const cell = (x, key) =>
    !x ? null : mode === "in" ? x.raw.in[key] || 0 : mode === "out" ? x.raw.out[key] || 0
      : (x.raw.in[key] || 0) + (x.raw.out[key] || 0);
  const rowTotals = hours.map((x) => (x ? TYPES.reduce((s, t) => s + cell(x, t.key), 0) : null));
  const tablePeak = rowTotals.reduce((b, v, i) => (v != null && (b < 0 || v > rowTotals[b]) ? i : b), -1);
  const colTotals = TYPES.map((t) => hours.reduce((s, x) => s + (cell(x, t.key) || 0), 0));
  const grand = colTotals.reduce((a, b) => a + b, 0);

  return (
    <div className="ip fix-function-page-y-auto" ref={rootRef} aria-busy={loading}>
      <style>{CSS}</style>

      {/* ตัวกรอง */}
      <section className="ip-card ip-filter">
        <label className="ip-field">
          <span className="ip-lbl">จุดติดตั้ง</span>
          <select value={cpId} onChange={(e) => setCpId(Number(e.target.value))}>
            {CHECKPOINTS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <div className="ip-field">
          <span className="ip-lbl">ช่วงเวลา</span>
          <Seg value={period} onChange={setPeriod} options={[
            { v: "day", t: "รายวัน" },
            { v: "month", t: "รายเดือน", disabled: true },
            { v: "year", t: "รายปี", disabled: true },
          ]} />
        </div>
        <div className="ip-field">
          <span className="ip-lbl">วันที่</span>
          <div className="ip-date">
            <button type="button" onClick={() => shiftDay(-1)} aria-label="วันก่อนหน้า">‹</button>
            <strong>{thDate(date)}</strong>
            <button type="button" onClick={() => shiftDay(1)} disabled={isToday} aria-label="วันถัดไป">›</button>
          </div>
        </div>
        <button type="button" className="ip-export" disabled={loading || !report}
          onClick={() => printPage(rootRef.current, `รายงานปริมาณจราจร_${cp.name}_${ymd(date)}`)}>
          Export PDF
        </button>
      </section>

      {/* หัวรายงาน */}
      <section className="ip-card ip-head">
        <div>
          <h2>รายงานข้อมูลปริมาณจราจรรายวัน</h2>
          <p className="ip-sub">Report Volume &amp; Classification · {thDate(date)}{isToday ? ` · ข้อมูลอัปเดตทุก 5 นาที${updatedAt ? ` (โหลดเมื่อ ${pad(updatedAt.getHours())}:${pad(updatedAt.getMinutes())})` : ""}` : ""}
            {report?.source === "vehicle_pass" ? " · ⚠️ records ยังไม่ครบ ใช้ข้อมูลดิบแทน" : ""}</p>
        </div>
        <dl className="ip-meta">
          <div><dt>จุดติดตั้ง</dt><dd>{cp.name}</dd></div>
          <div><dt>ถนน</dt><dd>{cp.road}</dd></div>
          <div><dt>วันที่</dt><dd>{thDate(date)}</dd></div>
        </dl>
      </section>

      {error && <div className="ip-error" role="alert">{error}</div>}

      <div className={loading ? "ip-body ip-loading" : "ip-body"}>
        {/* การ์ดสรุป */}
        <div className="ip-stats">
          <div className="ip-card ip-stat" style={{ "--c": "#cbd5e1" }}>
            <span className="ip-lbl-b">ปริมาณยานพาหนะทั้งหมด</span>
            <b>{fmt(total)}</b><small>คัน · รวม 2 ทิศทาง</small><i />
          </div>
          <div className="ip-card ip-stat" style={{ "--c": IN_COLOR }}>
            <span className="ip-lbl-b">ขาเข้า</span>
            <b style={{ color: IN_COLOR }}>{fmt(totalIn)}</b><small>{pct(totalIn, total)}% ของทั้งหมด</small><i />
          </div>
          <div className="ip-card ip-stat" style={{ "--c": OUT_COLOR }}>
            <span className="ip-lbl-b">ขาออก</span>
            <b style={{ color: OUT_COLOR }}>{fmt(totalOut)}</b><small>{pct(totalOut, total)}% ของทั้งหมด</small><i />
          </div>
          <div className="ip-card ip-stat" style={{ "--c": "#38bdf8" }}>
            <span className="ip-lbl-b">ชั่วโมงที่สูงสุด</span>
            <b style={{ color: "#38bdf8" }}>{peak ? `${pad(peak.h)}:00 น.` : "-"}</b>
            <small>{peak ? `${fmt(peak.in + peak.out)} คัน` : "ยังไม่มีข้อมูล"}</small><i />
          </div>
        </div>

        {/* 1) กราฟรายชั่วโมง */}
        <section className="ip-card">
          <div className="ip-title"><Badge n="1" />
            <div>
              <h3>ปริมาณยานพาหนะรายชั่วโมง แยกทิศทาง</h3>
              <p className="ip-sub">00:00–24:00 น.{peak ? ` · สูงสุด ${pad(peak.h)}:00–${pad(peak.h + 1)}:00 น. (${fmt(peak.in + peak.out)} คัน)` : ""}</p>
            </div>
          </div>
          <LineChart series={[
            { name: "ขาเข้า", color: IN_COLOR, values: hours.map((x, h) => (x && !(live && h === live.h) ? x.in : null)), live: liveSeries(live ? live.in : 0) },
            { name: "ขาออก", color: OUT_COLOR, values: hours.map((x, h) => (x && !(live && h === live.h) ? x.out : null)), live: liveSeries(live ? live.out : 0) },
          ]} />
          <div className="ip-legend">
            <span><i style={{ background: IN_COLOR }} />ขาเข้า</span>
            <span><i style={{ background: OUT_COLOR }} />ขาออก</span>
            {live && live.ok && <span><i className="ip-dash" />ประมาณการชั่วโมงปัจจุบัน</span>}
          </div>
          {live && (
            <p className="ip-sub ip-center">
              {live.ok
                ? `ชั่วโมง ${hourLabel(live.h)} ยังไม่ครบ · ข้อมูลถึง ${pad(live.h)}:${pad(live.covered)} น. นับได้ ${fmt(live.in + live.out)} คัน ใน ${live.covered} นาที · ประมาณ ${fmt(Math.round(((live.in + live.out) * 60) / live.covered))} คัน/ชั่วโมง`
                : `ชั่วโมง ${hourLabel(live.h)} เพิ่งเริ่ม (ข้อมูลถึง ${pad(live.h)}:${pad(live.covered)} น.) จะแสดงบนกราฟเมื่อมีข้อมูลครบ ${LIVE_MIN_MINUTES} นาที`}
            </p>
          )}
        </section>

        {/* 2) ตารางรายชั่วโมง แยกประเภท */}
        <section className="ip-card">
          <div className="ip-title ip-title-split">
            <div className="ip-title"><Badge n="2" />
              <div>
                <h3>ตารางปริมาณยานพาหนะรายชั่วโมง แยกตามประเภทยานพาหนะ</h3>
                <p className="ip-sub">หน่วย : คัน · {mode === "both" ? "รวม 2 ทิศทาง" : mode === "in" ? "ขาเข้า" : "ขาออก"} · แถวที่ไฮไลต์คือช่วงที่สูงสุด</p>
              </div>
            </div>
            <Seg value={mode} onChange={setMode} options={[
              { v: "both", t: "รวม 2 ทิศทาง" }, { v: "in", t: "ขาเข้า" }, { v: "out", t: "ขาออก" },
            ]} />
          </div>
          <div className="ip-tw">
            <table>
              <thead>
                <tr>
                  <th className="l">ช่วงเวลา</th>
                  {TYPES.map((t) => <th key={t.key}><i className="ip-dot" style={{ background: t.color }} />{t.label}</th>)}
                  <th>รวม</th>
                </tr>
              </thead>
              <tbody>
                {hours.map((x, h) => (
                  <tr key={h} className={h === tablePeak ? "peak" : ""}>
                    <td className="l mono">{hourLabel(h)}</td>
                    {TYPES.map((t) => <td key={t.key}>{x ? fmt(cell(x, t.key)) : "–"}</td>)}
                    <td className="b">{x ? fmt(rowTotals[h]) : "–"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="l">รวม</td>
                  {colTotals.map((v, i) => <td key={i}>{fmt(v)}</td>)}
                  <td>{fmt(grand)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* 3) สรุปตามประเภท */}
        <section className="ip-card">
          <div className="ip-title"><Badge n="3" />
            <div>
              <h3>สรุปตามประเภทยานพาหนะ</h3>
              <p className="ip-sub">หน่วย : คัน · สัดส่วนเทียบกับทั้งหมด</p>
            </div>
          </div>
          <div className="ip-sum">
            <table className="ip-tw-s">
              <thead>
                <tr><th className="l">ประเภทยานพาหนะ</th><th style={{ color: IN_COLOR }}>ขาเข้า</th>
                  <th style={{ color: OUT_COLOR }}>ขาออก</th><th>รวม</th><th className="l">สัดส่วน</th><th /></tr>
              </thead>
              <tbody>
                {typeRows.map((t) => (
                  <tr key={t.key}>
                    <td className="l b"><i className="ip-dot" style={{ background: t.color }} />{t.label}</td>
                    <td>{fmt(t.in)}</td><td>{fmt(t.out)}</td><td className="b">{fmt(t.total)}</td>
                    <td className="bar"><span><i style={{ width: `${pct(t.total, total)}%`, background: t.color }} /></span></td>
                    <td className="mono">{pct(t.total, total)}%</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td className="l">รวม</td><td style={{ color: IN_COLOR }}>{fmt(totalIn)}</td>
                  <td style={{ color: OUT_COLOR }}>{fmt(totalOut)}</td><td>{fmt(total)}</td><td /><td className="mono">{total ? "100.00%" : "0.00%"}</td></tr>
              </tfoot>
            </table>
            <Donut rows={typeRows} total={total} />
          </div>
          <GroupedBars rows={typeRows} />
          <div className="ip-legend">
            <span><i style={{ background: IN_COLOR }} />ขาเข้า</span>
            <span><i style={{ background: OUT_COLOR }} />ขาออก</span>
          </div>
        </section>
      </div>
    </div>
  );
};

/* ───────────── styles (scope ด้วย .ip) ───────────── */
const CSS = `
.ip{--bg:#0b1024;--card:rgba(22,30,62,.74);--line:rgba(120,150,220,.16);--mut:#8ea0c4;--ink:#e8eefb;
  min-height:100%;padding:16px;color:var(--ink);display:flex;flex-direction:column;gap:14px;
  background:radial-gradient(circle at 15% 0,#18244f 0,var(--bg) 58%);font-family:inherit}
.ip *{box-sizing:border-box}
.ip h2,.ip h3,.ip p,.ip dl,.ip dd{margin:0}
.ip-card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:18px 20px}
.ip-body{display:flex;flex-direction:column;gap:14px;transition:opacity .2s}
.ip-loading{opacity:.45;pointer-events:none}
.ip-error{padding:12px 16px;border-radius:12px;background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.4);color:#fecaca}
.ip-lbl,.ip-lbl-b{font-size:12px;color:var(--mut)}
.ip-lbl-b{font-size:14px;color:#c9d5ef;font-weight:600}
.ip-sub{font-size:12.5px;color:var(--mut);margin-top:2px}
.ip-filter{display:grid;grid-template-columns:1fr auto auto auto;gap:16px;align-items:end}
.ip-field{display:flex;flex-direction:column;gap:6px;min-width:0}
.ip select{height:42px;border-radius:12px;border:1px solid var(--line);background:rgba(8,13,34,.7);color:var(--ink);padding:0 12px;font:inherit}
.ip-seg{display:flex;gap:4px;padding:4px;border-radius:12px;border:1px solid var(--line);background:rgba(8,13,34,.7)}
.ip-seg button{border:0;background:transparent;color:var(--mut);padding:8px 16px;border-radius:9px;font:inherit;cursor:pointer;white-space:nowrap}
.ip-seg button.on{background:#38bdf8;color:#04243a;font-weight:700}
.ip-seg button:disabled{opacity:.4;cursor:not-allowed}
.ip-date{display:flex;align-items:center;justify-content:space-between;gap:10px;height:42px;padding:0 6px;border-radius:12px;border:1px solid var(--line);background:rgba(8,13,34,.7)}
.ip-date button{width:30px;height:30px;border:0;border-radius:8px;background:transparent;color:var(--ink);font-size:20px;cursor:pointer}
.ip-date button:disabled{opacity:.3;cursor:default}
.ip-export{height:42px;padding:0 20px;border:0;border-radius:12px;background:#38bdf8;color:#04243a;font:inherit;font-weight:700;cursor:pointer}
.ip-export:disabled{opacity:.5;cursor:wait}
.ip button:focus-visible,.ip select:focus-visible{outline:2px solid #7dd3fc;outline-offset:2px}
.ip-head{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap;align-items:center}
.ip-head h2{font-size:21px}
.ip-meta{display:flex;gap:32px;flex-wrap:wrap}
.ip-meta dt{font-size:11px;color:var(--mut)}
.ip-meta dd{font-weight:700;font-size:14px}
.ip-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.ip-stat{position:relative;display:flex;flex-direction:column;gap:6px;overflow:hidden}
.ip-stat b{font-size:30px;line-height:1.1}
.ip-stat small{font-size:11.5px;color:var(--mut)}
.ip-stat i{display:block;height:3px;border-radius:3px;background:var(--c);margin-top:6px}
.ip-title{display:flex;gap:12px;align-items:center;margin-bottom:12px}
.ip-title-split{justify-content:space-between;flex-wrap:wrap}
.ip-title-split .ip-title{margin:0}
.ip-title h3{font-size:16px}
.ip-badge{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:rgba(56,189,248,.18);color:#7dd3fc;font-weight:700;flex:none}
.ip-svg{width:100%;height:auto;display:block}
.ip-grid{stroke:rgba(148,163,184,.14);stroke-width:1}
.ip-tick{fill:#8ea0c4;font-size:11px}
.ip-tick-lg{font-size:12.5px;fill:#c9d5ef}
.ip-legend{display:flex;justify-content:center;gap:18px;font-size:12px;color:var(--mut);margin-top:6px}
.ip-legend i{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:6px;vertical-align:-1px}
.ip-legend i.ip-dash{width:12px;height:12px;border-radius:50%;border:2px solid #8ea0c4;background:none;vertical-align:-1px}
.ip-center{text-align:center}
.ip table{width:100%;border-collapse:collapse;font-size:13px}
.ip th,.ip td{padding:9px 14px;text-align:right;white-space:nowrap}
.ip th.l,.ip td.l{text-align:left}
.ip th{font-size:12px;color:#c9d5ef;background:#15204a;font-weight:600}
.ip tbody tr{border-top:1px solid rgba(120,150,220,.08)}
.ip tbody tr:nth-child(even){background:rgba(255,255,255,.02)}
.ip tr.peak{background:rgba(56,189,248,.16)!important}
.ip td.b{font-weight:700}
.ip .mono{font-variant-numeric:tabular-nums;letter-spacing:.2px}
.ip tfoot td{font-weight:700;background:#15204a;border-top:1px solid var(--line)}
.ip-tw{max-height:460px;overflow:auto;border:1px solid var(--line);border-radius:12px}
.ip-tw thead th{position:sticky;top:0;z-index:1}
.ip-tw tfoot td{position:sticky;bottom:0}
.ip-dot{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:8px}
.ip-sum{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:24px;align-items:center;margin-bottom:18px}
.ip-tw-s{border:1px solid var(--line);border-radius:12px;overflow:hidden}
.ip-tw-s td.bar{width:34%;padding-right:4px}
.ip-tw-s td.bar span{display:block;height:7px;border-radius:7px;background:rgba(148,163,184,.18)}
.ip-tw-s td.bar i{display:block;height:100%;border-radius:7px}
.ip-donut{width:min(100%,300px);justify-self:center}
@media (max-width:1000px){.ip-filter{grid-template-columns:1fr 1fr}.ip-stats{grid-template-columns:1fr 1fr}.ip-sum{grid-template-columns:1fr}}
@media (max-width:560px){.ip-filter,.ip-stats{grid-template-columns:1fr}}
`;

export default InstallationPoint;