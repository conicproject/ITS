import React, { useCallback, useEffect, useRef, useState } from "react";
import { FaTimes } from "react-icons/fa";
import apiClient from "../service/client"; // ปรับ path ให้ตรงโปรเจกต์
import { createPortal } from "react-dom";

const POLL_MS = 60000; // เรียก API ทุก 1 นาที
const MAX_TOASTS = 20; // popup ค้างจนกว่าจะคลิก จึงเผื่อจำนวนไว้มากขึ้น

const proxied = (url) => (url ? `/api/image-proxy?url=${encodeURIComponent(url)}` : null);

function playBeep() {
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        const ctx = new Ctx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "square";
        osc.frequency.value = 880;
        gain.gain.value = 0.08;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
        osc.onended = () => ctx.close();
    } catch {
        /* browser อาจบล็อกเสียงจนกว่าผู้ใช้จะคลิกหน้าเว็บ */
    }
}

const mapAlert = (row) => ({
    ...row,
    lpr: row.plate_no || "ไม่ทราบทะเบียน",
    province: row.province || "-",
    camera: row.checkpoint || "-",
    plateImage: proxied(row.plate_url),
    date: row.pass_time
        ? new Date(row.pass_time).toLocaleString("th-TH", {
              year: "numeric", month: "2-digit", day: "2-digit",
              hour: "2-digit", minute: "2-digit", second: "2-digit",
          })
        : "-",
});

function Toast({ violation, onClick, onClose }) {
    return (
        <div
            onClick={onClick}
            className="w-80 cursor-pointer rounded-xl border border-red-500/40 bg-[#1a0b12]/95 backdrop-blur p-3 shadow-2xl shadow-red-900/40"
        >
            <div className="flex items-start gap-3">
                {violation.plateImage && (
                    <img
                        src={violation.plateImage}
                        alt="plate"
                        className="w-16 h-12 object-cover rounded-md border border-white/10 shrink-0"
                    />
                )}
                <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-red-400">⚠ พบยานพาหนะ Blacklist</p>
                    <p className="text-base font-black text-white truncate">
                        {violation.lpr} {violation.province !== "-" && `(${violation.province})`}
                    </p>
                    <p className="text-xs text-white/60 truncate">{violation.camera}</p>
                    <p className="text-[11px] text-white/40">{violation.date}</p>
                </div>
                <button
                    onClick={(e) => { e.stopPropagation(); onClose(); }}
                    className="text-white/40 hover:text-white p-1"
                >
                    <FaTimes size={12} />
                </button>
            </div>
        </div>
    );
}

export default function BlacklistAlertProvider({ onOpen }) {
    const [alerts, setAlerts] = useState([]);
    const seenIdsRef = useRef(null);

    const dismiss = useCallback(
        (key) => setAlerts((prev) => prev.filter((a) => a.key !== key)),
        []
    );

    useEffect(() => {
        let timer;
        let cancelled = false;

        const poll = async () => {
            try {
                const res = await apiClient.post("/api/data_search_blacklist", {
                    date: "today",
                    page: 1,
                    page_size: 20,
                });

                if (res.data?.status === "success") {
                    const rows = Array.isArray(res.data.data) ? res.data.data : [];

                    if (seenIdsRef.current === null) {
                        seenIdsRef.current = new Set(rows.map((r) => r.id));
                    } else {
                        const fresh = rows.filter((r) => !seenIdsRef.current.has(r.id));
                        if (fresh.length > 0) {
                            fresh.forEach((r) => seenIdsRef.current.add(r.id));
                            const newAlerts = fresh.map((r) => ({
                                key: `${r.id}-${Date.now()}`,
                                violation: mapAlert(r),
                            }));
                            setAlerts((prev) => [...newAlerts, ...prev].slice(0, MAX_TOASTS));
                            playBeep();
                        }
                    }
                }
            } catch (err) {
                console.error("❌ poll blacklist error:", err);
            } finally {
                if (!cancelled) timer = setTimeout(poll, POLL_MS);
            }
        };

        poll();
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, []);

    return createPortal(
        <div className="fixed top-4 right-4 z-[10000] flex flex-col gap-2 max-h-[calc(100vh-2rem)] overflow-y-auto p-1">
            {alerts.map((a) => (
                <Toast
                    key={a.key}
                    violation={a.violation}
                    onClick={() => {
                        dismiss(a.key);
                        onOpen?.(a.violation); // เช่น navigate ไปหน้า blacklist
                    }}
                    onClose={() => dismiss(a.key)}
                />
            ))}
        </div>,
        document.body
    );
}