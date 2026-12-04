# backend/app/src/scheduler/record_report_scheduler.py
import json
import logging
import os
import shutil
import time
import threading
from datetime import datetime, timedelta, time as time_cls
from zoneinfo import ZoneInfo

from src.connection.postgres import PostgresConnection
from src.repositories.record_report import (
    INBOUND_DIRECTION_KEY,
    OUTBOUND_DIRECTION_KEY,
    AREA_PREFIX_LEN,
)
from src.services.record_report import (
    RecordReportService,
    ReportGenerationError,
    DAILY_REPORT_DIR,
    archived_report_path,
)

logger = logging.getLogger(__name__)

service = RecordReportService()
_pg = PostgresConnection()

_scheduler_started = False

# ระบุ timezone ในโค้ดเลย ไม่ต้องพึ่งค่า TZ ของ container (Docker ส่วนใหญ่เป็น UTC)
# ถ้าเจอ ZoneInfoNotFoundError ให้เพิ่ม tzdata ใน requirements.txt
TZ = ZoneInfo("Asia/Bangkok")

# เวลาที่รันของแต่ละวัน (หลังเที่ยงคืน) — เผื่อ buffer สั้น ๆ ให้ slot สุดท้ายของเมื่อวาน (23:55-24:00)
# ถูกบันทึกลง records เสร็จก่อนที่จะเริ่ม generate PDF
DAILY_RUN_TIME = time_cls(0, 15)

# ───────────── records: สรุปจาก vehicle_pass ทุก 5 นาที ─────────────
# 1 slot = 5 นาที, time_range_id = 1..288 (00:00-00:05 = 1 ... 23:55-24:00 = 288) reset ทุกวัน
# 1 row = 1 checkpoint x 1 ประเภทรถ x 1 slot (ใส่ครบทุก type แม้เป็น 0)
SLOT_MINUTES = 5
SLOTS_PER_DAY = 24 * 60 // SLOT_MINUTES
BUFFER_SEC = 10          # รอให้ pipeline เขียน vehicle_pass ของ slot ท้าย ๆ เสร็จก่อน

# lane_no ใน vehicle_pass เป็นเลนภายในกล้อง (1-2) -> lane_name ของ checkpoint = offset + lane_no
# key = 8 ตัวแรกของ crossing_index_code (กล้อง ITS เท่านั้น กล้อง ICD ไม่มีข้อมูลใน vehicle_pass)
# ✅ = ยืนยันจากจำนวนเลนของกล้อง   ⚠️ = เดา (กล้อง 2 ตัวที่มี 2 เลนเท่ากัน แยกไม่ออก) ถ้าสลับ ให้สลับ offset
CROSSING_LANE_OFFSET = {
    # checkpoint 1 IN  (cam1 = lane_name 1, cam2 = 2-3, cam3 = 4-5)
    "f31ea9de": 0,  # ✅ cam1 Sihaburanukit IN C1
    "77c85049": 1,  # ✅ cam2 Sihaburanukit IN C2
    "6e12cda1": 3,  # ✅ cam3 Sihaburanukit IN C3
    # checkpoint 1 OUT (cam4 = lane_name 1, cam5 = 2-3)
    "4b5962f1": 0,  # ✅ cam4
    "c78ae4a0": 1,  # ✅ cam5
    # checkpoint 2 IN  (cam8 = lane_name 1-2, cam9 = 3-4)
    "2b37d85b": 0,  # ✅ cam8
    "de0d1138": 2,  # ✅ cam9
    # checkpoint 2 OUT (cam10 = lane_name 1, cam11 = 2-3)
    "10188ecb": 0,  # ✅ cam10
    "c304f63a": 1,  # ✅ cam11
}
_warned_crossings = set()


def _lane_name(crossing: str, lane_no) -> str:
    off = CROSSING_LANE_OFFSET.get(crossing)
    if off is None:
        if crossing not in _warned_crossings:
            _warned_crossings.add(crossing)
            logger.warning("⚠️ crossing %s ไม่อยู่ใน CROSSING_LANE_OFFSET ใช้ lane_no ตรง ๆ", crossing)
        off = 0
    return str(off + int(lane_no))
SPEED_COLUMN = "vehicle_speed"  # ชื่อ column ความเร็วใน vehicle_pass (ยืนยันจาก schema แล้ว)

# หมายเหตุ: DAILY_REPORT_DIR ถูกย้ายไปกำหนดที่ services/record_report.py
# (อ่านจาก env DAILY_REPORT_DIR, ค่าเริ่มต้น /app/generated_reports) และต้อง mount เป็น volume


def _now() -> datetime:
    """เวลาปัจจุบันตาม Asia/Bangkok (timezone-aware)"""
    return datetime.now(TZ)


def _get_next_daily_run() -> datetime:
    """คำนวณเวลารันครั้งถัดไป (วันนี้ถ้ายังไม่ถึง DAILY_RUN_TIME, ไม่งั้นพรุ่งนี้)"""
    now = _now()
    target = datetime.combine(now.date(), DAILY_RUN_TIME, tzinfo=TZ)
    if now >= target:
        target += timedelta(days=1)
    return target


def _next_boundary(now: datetime) -> datetime:
    """ขอบ slot 5 นาทีถัดไป (นาทีที่หาร 5 ลงตัว)"""
    base = now.replace(second=0, microsecond=0)
    base -= timedelta(minutes=base.minute % SLOT_MINUTES)
    return base + timedelta(minutes=SLOT_MINUTES)


def time_range_id(slot_start: datetime) -> int:
    """00:00 -> 1, 00:05 -> 2, ... 23:55 -> 288"""
    return (slot_start.hour * 60 + slot_start.minute) // SLOT_MINUTES + 1


# ───────────────────────── records ─────────────────────────
def _fetch_counts(cur, prefixes, start: datetime, end: datetime):
    cur.execute(
        f"""
        SELECT direction_index, LEFT(crossing_index_code, 8) AS crossing, lane_no, vehicle_type,
               COUNT(*) AS n,
               COALESCE(SUM({SPEED_COLUMN}), 0) AS speed_sum,
               COUNT({SPEED_COLUMN}) AS speed_n
        FROM vehicle_pass
        WHERE pass_time >= %(s)s AND pass_time < %(e)s
          AND LEFT(area_code, %(plen)s) = ANY(%(areas)s)
          AND direction_index IN (%(in_key)s, %(out_key)s)
          AND COALESCE(vehicle_type, '') <> 'pedestrian'
        GROUP BY 1, 2, 3, 4
        """,
        {
            "s": start, "e": end, "plen": AREA_PREFIX_LEN, "areas": prefixes,
            "in_key": INBOUND_DIRECTION_KEY, "out_key": OUTBOUND_DIRECTION_KEY,
        },
    )
    return cur.fetchall()


def save_slot(slot_start: datetime) -> None:
    """สรุป slot [slot_start, slot_start+5min) ลง records (ลบของเดิมใน slot นั้นก่อน -> รันซ้ำได้)"""
    slot_end = slot_start + timedelta(minutes=SLOT_MINUTES)
    tr_id = time_range_id(slot_start)
    created_date = slot_start.replace(tzinfo=None)  # เวลาเริ่มของ slot (00:00, 00:05, ...) ไม่ใช่เวลาที่รัน (slot 288 รันหลังเที่ยงคืน)
    day_start = datetime.combine(slot_start.date(), time_cls.min)
    day_end = day_start + timedelta(days=1)
    created_at = _now().replace(tzinfo=None)

    checkpoints = service.repo.get_all_checkpoints()
    if not checkpoints:
        logger.warning("⚠️ ไม่พบ checkpoint ข้าม slot %s", tr_id)
        return

    # pass_time ใน vehicle_pass เป็น naive local time (ตามที่ report ใช้อยู่)
    s_naive, e_naive = slot_start.replace(tzinfo=None), slot_end.replace(tzinfo=None)

    conn = cur = None
    try:
        conn = _pg.get_connection()
        cur = conn.cursor()

        cur.execute("SELECT type_id, type_name FROM vehicle_type")
        type_ids = {name: tid for tid, name in cur.fetchall()}
        other_id = type_ids.get("other")

        # เลนทั้งหมดของแต่ละ checkpoint/ทิศ จากตาราง lane (ใช้ pre-fill key ให้ครบ รวมเลนกล้อง ICD เป็น 0)
        cur.execute("SELECT checkpoint_id, road_direction, lane_name FROM lane")
        lane_names = {}
        for cid, rd, ln in cur.fetchall():
            d = INBOUND_DIRECTION_KEY if rd == "inbound" else OUTBOUND_DIRECTION_KEY
            lane_names.setdefault((cid, d), set()).add(int(ln))

        for cp in checkpoints:
            acc = {
                tid: {"in": 0, "out": 0, "lane": {}, "lspd": {}, "lspd_n": {}, "spd": 0.0, "spd_n": 0}
                for tid in type_ids.values()
            }

            if cp["area_prefixes"]:
                for direction, crossing, lane_no, vtype, n, spd_sum, spd_n in _fetch_counts(
                    cur, cp["area_prefixes"], s_naive, e_naive
                ):
                    tid = type_ids.get(vtype, other_id)  # ชื่อที่ไม่อยู่ใน vehicle_type -> other
                    if tid is None:
                        continue
                    a = acc[tid]
                    a["in" if direction == INBOUND_DIRECTION_KEY else "out"] += int(n)
                    lane = (direction, _lane_name(crossing, lane_no))  # (ทิศ, lane_name)
                    a["lane"][lane] = a["lane"].get(lane, 0) + int(n)
                    a["lspd"][lane] = a["lspd"].get(lane, 0.0) + float(spd_sum)
                    a["lspd_n"][lane] = a["lspd_n"].get(lane, 0) + int(spd_n)
                    a["spd"] += float(spd_sum)
                    a["spd_n"] += int(spd_n)

            rows = []
            for tid, a in acc.items():
                # แยกตามทิศ เพราะ lane_name ซ้ำข้ามทิศ: {"eastWest": {"1": n, ...}, "westEast": {...}}
                lanes = {
                    d: {str(i): 0 for i in sorted(lane_names.get((cp["checkpoint_id"], d), ()))}
                    for d in (INBOUND_DIRECTION_KEY, OUTBOUND_DIRECTION_KEY)
                }
                lane_speed = {d: {k: 0 for k in v} for d, v in lanes.items()}
                for (d, ln), v in a["lane"].items():
                    lanes[d][ln] = v
                    sn = a["lspd_n"].get((d, ln), 0)
                    lane_speed[d][ln] = round(a["lspd"][(d, ln)] / sn) if sn else 0
                rows.append((
                    cp["checkpoint_id"],
                    json.dumps({INBOUND_DIRECTION_KEY: a["in"], OUTBOUND_DIRECTION_KEY: a["out"]}),
                    tid,
                    a["in"] + a["out"],
                    tr_id,
                    created_date,
                    created_at,
                    json.dumps(lanes),
                    json.dumps(lane_speed),
                    round(a["spd"] / a["spd_n"]) if a["spd_n"] else 0,
                ))

            # ลบด้วย "ทั้งวัน + time_range_id" (ไม่ใช้ created_date ตรง ๆ) เพื่อเก็บกวาดแถวเก่าที่ created_date = 00:00 ด้วย
            cur.execute(
                "DELETE FROM records WHERE checkpoint_id = %s "
                "AND created_date >= %s AND created_date < %s AND time_range_id = %s",
                (cp["checkpoint_id"], day_start, day_end, tr_id),
            )
            cur.executemany(
                """
                INSERT INTO records
                    (checkpoint_id, direction, car_type_id, volume, time_range_id,
                     created_date, created_at, lane_volume, lane_speed, avg_speed)
                VALUES (%s, %s::jsonb, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s)
                """,
                rows,
            )

        conn.commit()  # ทุก checkpoint ใน slot เดียวกัน commit ทีเดียว
        logger.info("💾 records slot=%s (%s-%s) saved, %s checkpoints",
                    tr_id, slot_start.strftime("%H:%M"), slot_end.strftime("%H:%M"), len(checkpoints))
    except Exception:
        if conn:
            conn.rollback()
        logger.exception("❌ save_slot ล้มเหลว slot=%s date=%s", tr_id, slot_start.date())
    finally:
        if cur:
            cur.close()
        if conn:
            conn.close()


def backfill_day(day) -> int:
    """เติม slot ที่ขาดของวัน day ลง records (เรียกก่อนสร้างรายงาน) คืนจำนวน slot ที่เติม"""
    day_start_naive = datetime.combine(day, time_cls.min)
    conn = cur = None
    try:
        conn = _pg.get_connection()
        cur = conn.cursor()
        cur.execute(
            "SELECT DISTINCT time_range_id FROM records WHERE created_date >= %s AND created_date < %s",
            (day_start_naive, day_start_naive + timedelta(days=1)),
        )
        have = {r[0] for r in cur.fetchall()}
    except Exception:
        logger.exception("❌ backfill_day: อ่าน records ไม่สำเร็จ day=%s", day)
        return 0
    finally:
        if cur:
            cur.close()
        if conn:
            conn.close()

    day_start = datetime.combine(day, time_cls.min, tzinfo=TZ)
    missing = [i for i in range(1, SLOTS_PER_DAY + 1) if i not in have]
    for i in missing:
        save_slot(day_start + timedelta(minutes=(i - 1) * SLOT_MINUTES))
    if missing:
        logger.warning("🩹 backfill records day=%s เติม %s slot", day, len(missing))
    return len(missing)


# ───────────────────────── รายงาน PDF รายวัน ─────────────────────────
def run_daily_report_generation():
    """สร้าง PDF รายงานของ 'เมื่อวาน' (วันที่เพิ่งจบไปเต็มวัน) แค่ครั้งเดียว
    ไม่ต้อง loop ทีละ slot — generate_daily_pdf query ข้อมูลทั้งวันมาสร้าง PDF ในทีเดียว
    (เรียก generate_daily_pdf ตรง ๆ เพื่อให้สร้างใหม่เสมอ ไม่ไปหยิบไฟล์เก่าที่เก็บไว้)"""
    target_day = _now().date() - timedelta(days=1)
    logger.info(f"📄 เริ่มสร้างรายงาน PDF ประจำวัน {target_day.isoformat()}")

    backfill_day(target_day)  # ให้ records ของเมื่อวานครบก่อนสร้างรายงาน

    try:
        pdf_path = service.generate_daily_pdf(target_day)
        logger.info(f"✅ สร้างรายงานสำเร็จ: {pdf_path}")
        _archive_report(pdf_path, target_day)
    except ReportGenerationError as e:
        logger.error(f"❌ สร้างรายงานไม่สำเร็จ ({target_day.isoformat()}): {e}")
    except Exception:
        logger.exception(f"❌ เกิดข้อผิดพลาดไม่คาดคิดขณะสร้างรายงาน ({target_day.isoformat()})")


def _archive_report(tmp_pdf_path: str, day) -> None:
    """ย้าย PDF จาก temp dir ไปเก็บถาวรไว้ที่ DAILY_REPORT_DIR
    - copy ไปไฟล์ .tmp ก่อน แล้ว os.replace (atomic) กัน endpoint อ่านไฟล์ที่ copy ยังไม่เสร็จ
    - ลบไฟล์ต้นฉบับใน temp หลัง copy สำเร็จ ไม่ให้ไฟล์ค้าง"""
    try:
        os.makedirs(DAILY_REPORT_DIR, exist_ok=True)
        dest_path = archived_report_path(day)
        partial_path = dest_path + ".tmp"

        shutil.copy2(tmp_pdf_path, partial_path)
        os.replace(partial_path, dest_path)
        logger.info(f"📦 เก็บรายงานถาวรไว้ที่ {dest_path}")

        try:
            os.remove(tmp_pdf_path)
        except OSError:
            logger.exception(f"⚠️ ลบไฟล์ temp ไม่สำเร็จ: {tmp_pdf_path}")
    except OSError:
        logger.exception(f"⚠️ ย้ายไฟล์รายงานไปเก็บถาวรไม่สำเร็จ (tmp={tmp_pdf_path})")


# ───────────────────────── loop เดียว ─────────────────────────
def _scheduler_loop():
    next_daily = _get_next_daily_run()
    logger.info(f"⏳ Next daily report at {next_daily.strftime('%Y-%m-%d %H:%M:%S %Z')}")

    while True:
        try:
            boundary = _next_boundary(_now())
            time.sleep(max((boundary + timedelta(seconds=BUFFER_SEC) - _now()).total_seconds(), 0))

            # 1) records ก่อนเสมอ — slot ที่เพิ่งจบ = [boundary-5min, boundary) (คิดจาก boundary กัน drift)
            save_slot(boundary - timedelta(minutes=SLOT_MINUTES))

            # 2) ถึงเวลารายงานรายวัน -> แยก thread กัน PDF ที่ใช้เวลานานไปบล็อก slot 5 นาที
            if _now() >= next_daily:
                threading.Thread(target=run_daily_report_generation, daemon=True).start()
                next_daily = _get_next_daily_run()
        except Exception:
            logger.exception("❌ scheduler loop error")
            time.sleep(1)


def start_scheduler():
    global _scheduler_started
    if _scheduler_started:
        logger.warning("⚠️ Scheduler already running, skipping... ")
        return
    _scheduler_started = True

    thread = threading.Thread(target=_scheduler_loop, daemon=True)
    thread.start()
    logger.info(
        f"🚀 Scheduler started — records ทุก {SLOT_MINUTES} นาที, "
        f"รายงานรายวัน {DAILY_RUN_TIME.strftime('%H:%M')} (Asia/Bangkok)"
    )