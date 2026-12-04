import { useState, useEffect, useRef } from 'react';
import { FaCalendar, FaChevronLeft, FaChevronRight } from 'react-icons/fa';

// ─────────────────────────────────────────────────────────────
// API config
// ─────────────────────────────────────────────────────────────
// ใช้ VITE_API_URL ให้ตรงกับชื่อตัวแปรที่ตั้งไว้ใน env/.env ของโปรเจกต์
const API_BASE_URL = import.meta.env?.VITE_API_URL || '';

// TODO: แก้ให้ดึง token จริงจาก auth context / localStorage ของระบบคุณ
const getAuthToken = () => localStorage.getItem('token');

// ─────────────────────────────────────────────────────────────
// Date — utils
// ─────────────────────────────────────────────────────────────
const THAI_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];
const THAI_MONTHS_ABBR = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
];
const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const isSameDay = (a, b) =>
  !!a && !!b &&
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();
const pad2 = (n) => String(n).padStart(2, "0");
const toDateInputStr = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const formatShortThai = (d) => `${d.getDate()} ${THAI_MONTHS_ABBR[d.getMonth()]} ${d.getFullYear() + 543}`;
const daysInMonth = (year, month) => new Date(year, month + 1, 0).getDate();
const firstWeekdayOfMonth = (year, month) => new Date(year, month, 1).getDay();

/**
 * DatePicker
 * ปุ่มเดียวแสดงวันที่ที่เลือก กดแล้วเปิดปฏิทินแบบไทย (พ.ศ.) ให้เลือก "วันเดียว"
 * เลือกได้เฉพาะวันที่ผ่านมาแล้วเท่านั้น (ไม่รวมวันนี้และวันในอนาคต)
 */
const DatePicker = ({ value, onChange }) => {
  const today = startOfDay(new Date());
  const [open, setOpen] = useState(false);
  const [viewDate, setViewDate] = useState(new Date(value.getFullYear(), value.getMonth(), 1));
  const wrapRef = useRef(null);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const goMonth = (delta) => {
    setViewDate((v) => new Date(v.getFullYear(), v.getMonth() + delta, 1));
  };

  const handleDayClick = (day) => {
    if (day >= today) return; // ห้ามเลือกวันนี้และอนาคต
    onChange(day);
    setOpen(false);
  };

  const handleResetYesterday = () => {
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    onChange(yesterday);
    setViewDate(new Date(yesterday.getFullYear(), yesterday.getMonth(), 1));
  };

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const totalDays = daysInMonth(year, month);
  const leadBlanks = firstWeekdayOfMonth(year, month);
  const cells = [
    ...Array.from({ length: leadBlanks }, () => null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ];

  const control =
    "h-[46px] px-3.5 rounded-[11px] bg-white/5 border border-white/10 text-sm font-medium text-white " +
    "focus:outline-none focus:border-sky-400/50 transition-colors w-full flex items-center gap-2 cursor-pointer select-none";

  return (
    <div className="relative" ref={wrapRef}>
      <button type="button" onClick={() => setOpen((o) => !o)} className={control}>
        <FaCalendar className="text-sky-400 shrink-0" size={14} />
        <span className="text-white">{formatShortThai(value)}</span>
      </button>

      {open && (
        <div className="absolute z-50 mt-2 w-[340px] rounded-2xl border border-white/10 bg-[#0b1120] shadow-2xl p-4 text-white">
          <div className="flex items-center justify-between mb-3">
            <span className="font-bold text-[15px]">
              {THAI_MONTHS[month]} {year + 543}
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => goMonth(-1)}
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-white/10 transition-colors"
              >
                <FaChevronLeft size={11} />
              </button>
              <button
                type="button"
                onClick={() => goMonth(1)}
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-white/10 transition-colors"
              >
                <FaChevronRight size={11} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 mb-1">
            {WEEKDAYS.map((w, i) => (
              <div key={i} className="text-center text-[12px] text-[rgba(220,234,255,.4)] py-1">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-1">
            {cells.map((day, idx) => {
              if (day === null) return <div key={`b${idx}`} />;
              const dayDate = new Date(year, month, day);
              const isSelected = isSameDay(dayDate, value);
              const isDisabled = dayDate >= today; // วันนี้และอนาคตเลือกไม่ได้

              let cellClass = "text-white hover:bg-white/10";
              if (isDisabled) cellClass = "text-[rgba(220,234,255,.2)] cursor-not-allowed";
              else if (isSelected) cellClass = "bg-emerald-400 text-slate-900 font-bold";

              return (
                <div key={day} className="flex items-center justify-center">
                  <button
                    type="button"
                    disabled={isDisabled}
                    onClick={() => handleDayClick(dayDate)}
                    className={`w-9 h-9 rounded-full text-[13px] flex items-center justify-center transition-colors ${cellClass}`}
                  >
                    {day}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between mt-4 pt-3 border-t border-white/10">
            <span className="text-[12px] text-[rgba(220,234,255,.5)]">
              เลือกได้เฉพาะวันที่ผ่านมาแล้ว
            </span>
          </div>
          <button
            type="button"
            onClick={handleResetYesterday}
            className="mt-2 w-full text-center text-[13px] text-sky-400 hover:text-sky-300 transition-colors py-1"
          >
            รีเซ็ตเป็นเมื่อวาน
          </button>
        </div>
      )}
    </div>
  );
};

// รายงานรวมทุกจุดติดตั้งที่มีในระบบไว้ในไฟล์เดียว ไม่ต้องเลือก checkpoint
function VehicleReport() {
  const today = startOfDay(new Date());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const currentYear = today.getFullYear();
  const currentMonthIndex = today.getMonth();

  // "เดือนที่แล้ว" ของวันนี้ (รองรับกรณีเดือนนี้คือ ม.ค. ต้องข้ามไปปีที่แล้ว)
  const lastMonthDate = new Date(currentYear, currentMonthIndex - 1, 1);
  const lastMonthIndex = lastMonthDate.getMonth();
  const lastMonthYear = lastMonthDate.getFullYear();

  // รายปีสำหรับ "รายเดือน" — รวมปีนี้ได้ (แค่ห้ามเป็นเดือนปัจจุบันของปีนี้)
  const YEAR_LIST_FOR_MONTH = Array.from({ length: 6 }, (_, i) => currentYear - i);
  // รายปีสำหรับ "รายปี" — ไม่รวมปีปัจจุบัน เลือกได้ตั้งแต่ปีที่แล้วย้อนหลังไป 5 ปี
  const YEAR_LIST_FOR_YEAR = Array.from({ length: 5 }, (_, i) => currentYear - 1 - i);

  const [periodMode, setPeriodMode] = useState('day'); // 'day' | 'month' | 'year'
  const [selectedDate, setSelectedDate] = useState(yesterday);
  const [selectedMonth, setSelectedMonth] = useState(lastMonthIndex);
  const [selectedMonthYear, setSelectedMonthYear] = useState(lastMonthYear);
  const [selectedYear, setSelectedYear] = useState(currentYear - 1);
  const [format, setFormat] = useState('pdf');
  const [isGenerating, setIsGenerating] = useState(false);

  // เดือนที่เลือกได้ของปีที่เลือกอยู่ (ถ้าเป็นปีนี้ ตัดเดือนปัจจุบันและเดือนในอนาคตออก)
  const availableMonths = THAI_MONTHS
    .map((label, index) => ({ label, index }))
    .filter(({ index }) => selectedMonthYear < currentYear || index < currentMonthIndex);

  const handleMonthYearChange = (y) => {
    setSelectedMonthYear(y);
    // ถ้าเปลี่ยนมาเป็นปีนี้ และเดือนที่เลือกไว้ไม่ผ่านเงื่อนไขแล้ว ให้เลื่อนไปเดือนที่แล้ว
    if (y === currentYear && selectedMonth >= currentMonthIndex) {
      setSelectedMonth(currentMonthIndex - 1 >= 0 ? currentMonthIndex - 1 : 11);
    }
  };

  const handleGenerate = async () => {
    // TODO: backend รองรับเฉพาะรายงาน "รายวัน" + PDF เท่านั้นตอนนี้
    // รายเดือน/รายปี และไฟล์ Excel ยังไม่มี endpoint รองรับ
    if (periodMode !== 'day') {
      alert('ตอนนี้ระบบรองรับเฉพาะรายงานแบบ "รายวัน" เท่านั้น โหมดรายเดือน/รายปีกำลังพัฒนาเพิ่มเติม');
      return;
    }
    if (format !== 'pdf') {
      alert('ตอนนี้ระบบรองรับเฉพาะไฟล์ PDF เท่านั้น ไฟล์ Excel ยังไม่พร้อมใช้งาน');
      return;
    }

    const dateStr = toDateInputStr(selectedDate);
    setIsGenerating(true);

    try {
      const token = getAuthToken();
      const url = `${API_BASE_URL}/api/reports/traffic/pdf?date=${dateStr}`;
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });

      if (!res.ok) {
        // backend ตอนนี้ส่ง JSON { detail: "..." } กลับมาตอน error (400/401/500)
        // พยายามอ่าน detail จริงก่อน ถ้า parse ไม่ได้ค่อย fallback เป็นข้อความทั่วไปตาม status
        let message =
          res.status === 400
            ? 'ข้อมูลที่ส่งไม่ถูกต้อง กรุณาตรวจสอบวันที่ที่เลือก'
            : res.status === 401
            ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'
            : 'สร้างรายงานไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
        try {
          const errBody = await res.json();
          if (errBody?.detail) message = errBody.detail;
        } catch {
          // response ไม่ใช่ JSON (เช่น 401 จาก middleware อื่น) — ใช้ message fallback ด้านบนแทน
        }
        throw new Error(message);
      }

      // เช็คให้แน่ใจว่าได้ PDF จริง ไม่ใช่ error body ที่หลุดมาพร้อม status 200
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/pdf')) {
        throw new Error('ไฟล์ที่ได้รับไม่ใช่ PDF กรุณาลองใหม่อีกครั้ง');
      }

      const blob = await res.blob();
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `traffic_report_all_${dateStr}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(downloadUrl);
    } catch (err) {
      console.error('Generate report failed:', err);
      alert(err.message || 'สร้างรายงานไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleReset = () => {
    setPeriodMode('day');
    setSelectedDate(yesterday);
    setSelectedMonth(lastMonthIndex);
    setSelectedMonthYear(lastMonthYear);
    setSelectedYear(currentYear - 1);
    setFormat('pdf');
  };

  return (
    <div className="min-h-screen bg-slate-950 py-12 px-4">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold mb-2 text-slate-50">ระบบสร้างรายงาน</h1>
          <p className="text-slate-400">เลือกตัวเลือกและกำหนดค่าสำหรับการสร้างรายงานของคุณ</p>
        </div>

        {/* Report Options Card */}
        <div className="rounded-2xl shadow-lg p-8 border border-slate-800 bg-slate-900">
          <h2 className="text-xl font-bold mb-1 text-slate-50">ตัวเลือกรายงาน</h2>
          <p className="text-slate-400 text-sm mb-8">เลือกประเภทรายงานและช่วงเวลาที่ต้องการ</p>

          {/* Period */}
          <div className="mb-6">

            {/* Mode toggle */}
            <div className="flex gap-0 mb-3 bg-slate-950 rounded-full p-1 border border-slate-800 w-fit">
              {[
                { key: 'day', label: 'รายวัน' },
                { key: 'month', label: 'รายเดือน' },
                { key: 'year', label: 'รายปี' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPeriodMode(opt.key)}
                  className={`py-2 px-5 rounded-full text-sm font-medium transition-all ${periodMode === opt.key
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {periodMode === 'day' && (
              <DatePicker
                value={selectedDate}
                onChange={(d) => setSelectedDate(d)}
              />
            )}

            {periodMode === 'month' && (
              <div className="flex items-center gap-2 w-full">
                <div className="relative flex-1 min-w-0">
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    className="h-[46px] pl-3.5 pr-8 w-full rounded-[11px] bg-white/5 border border-white/10 text-sm font-medium text-white focus:outline-none focus:border-sky-400/50 transition-colors appearance-none"
                  >
                    {availableMonths.map(({ label, index }) => (
                      <option key={index} value={index} className="text-slate-900">{label}</option>
                    ))}
                  </select>
                  <svg className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
                <div className="relative flex-1 min-w-0">
                  <select
                    value={selectedMonthYear}
                    onChange={(e) => handleMonthYearChange(Number(e.target.value))}
                    className="h-[46px] pl-3.5 pr-8 w-full rounded-[11px] bg-white/5 border border-white/10 text-sm font-medium text-white focus:outline-none focus:border-sky-400/50 transition-colors appearance-none"
                  >
                    {YEAR_LIST_FOR_MONTH.map((y) => (
                      <option key={y} value={y} className="text-slate-900">{y + 543}</option>
                    ))}
                  </select>
                  <svg className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </div>
            )}

            {periodMode === 'year' && (
              <div className="relative w-full sm:w-1/2">
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="h-[46px] pl-3.5 pr-8 w-full rounded-[11px] bg-white/5 border border-white/10 text-sm font-medium text-white focus:outline-none focus:border-sky-400/50 transition-colors appearance-none"
                >
                  {YEAR_LIST_FOR_YEAR.map((y) => (
                    <option key={y} value={y} className="text-slate-900">{y + 543}</option>
                  ))}
                </select>
                <svg className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            )}
          </div>

          {/* Format */}
          <div className="mb-8">
            <label className="block text-sm font-medium text-slate-300 mb-2">
              รูปแบบไฟล์
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setFormat('pdf')}
                className={`p-4 rounded-xl border-2 font-medium transition-all ${format === 'pdf'
                    ? 'border-blue-500 bg-blue-500/10'
                    : 'border-slate-700 hover:border-slate-600'
                  }`}
              >
                <div className="flex items-center justify-center gap-2">
                  <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${format === 'pdf' ? 'border-blue-500' : 'border-slate-500'
                    }`}>
                    {format === 'pdf' && <div className="w-2.5 h-2.5 bg-blue-500 rounded-full" />}
                  </div>
                  <span className="text-slate-100">PDF</span>
                </div>
              </button>
              <button
                onClick={() => setFormat('excel')}
                className={`p-4 rounded-xl border-2 font-medium transition-all ${format === 'excel'
                    ? 'border-blue-500 bg-blue-500/10'
                    : 'border-slate-700 hover:border-slate-600'
                  }`}
              >
                <div className="flex items-center justify-center gap-2">
                  <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${format === 'excel' ? 'border-blue-500' : 'border-slate-500'
                    }`}>
                    {format === 'excel' && <div className="w-2.5 h-2.5 bg-blue-500 rounded-full" />}
                  </div>
                  <span className="text-slate-100">Excel</span>
                </div>
              </button>
            </div>
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-3">
            <button
              onClick={handleReset}
              disabled={isGenerating}
              className="px-6 py-3 rounded-xl border border-slate-700 font-medium text-slate-300 hover:bg-slate-800 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              ล้างข้อมูล
            </button>
            <button
              onClick={handleGenerate}
              disabled={isGenerating}
              className="px-6 py-3 rounded-xl bg-blue-600 text-white font-medium hover:bg-blue-500 transition-all flex items-center gap-2 shadow-md disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              {isGenerating ? 'กำลังสร้างรายงาน...' : 'สร้างรายงาน'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default VehicleReport;