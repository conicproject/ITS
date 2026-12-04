from src.services.vehicle import VehicleService
from src.services.blacklist import BlacklistService
from src.services.greenlist import GreenlistService
from src.services.tax import TaxService
import logging
import time
import threading
from datetime import datetime, timedelta

logger = logging.getLogger(__name__)

service = VehicleService()
blacklist_service = BlacklistService()
greenlist_service = GreenlistService()
tax_service = TaxService()

_scheduler_started = False


def _get_next_5m_slot() -> datetime:
    now = datetime.now()
    next_minute = ((now.minute // 5) + 1) * 5
    if next_minute >= 60:
        return now.replace(second=0, microsecond=0, minute=0) + timedelta(hours=1)
    return now.replace(second=0, microsecond=0, minute=next_minute)


def _scheduler_loop():
    while True:
        next_slot = _get_next_5m_slot()
        delay = (next_slot - datetime.now()).total_seconds()

        logger.info(f"⏳ Next run at {next_slot.strftime('%H:%M:%S')} (in {delay:.1f}s)")
        time.sleep(delay)

        run_service_vehicle_5m(next_slot)


def run_service_vehicle_5m(slot_end: datetime):
    try:
        # ✅ ใช้เวลา pass_time ล่าสุดที่มีจริงใน DB เป็นจุดเริ่มต้น แทนการเดา "5 นาทีที่แล้ว"
        # กันเคสรอบก่อนหน้า sync ไม่ครบ — รอบนี้จะดึงย้อนไปชดเชยส่วนที่ขาดให้เอง
        last_synced = service.get_last_pass_time()
        slot_start = last_synced if last_synced else (slot_end - timedelta(minutes=5))

        resumed_note = " (resume จากข้อมูลล่าสุดใน DB)" if last_synced else " (ไม่มีข้อมูลเดิม ใช้ default 5 นาที)"
        logger.info(
            f"⏰ Running service_vehicle_5m [{slot_start.strftime('%H:%M:%S')} → {slot_end.strftime('%H:%M:%S')}]"
            f"{resumed_note}"
        )

        result = service.service_vehicle_5m({"slot_start": slot_start, "slot_end": slot_end})
        logger.info(f"✅ service_vehicle_5m completed: {result}")

        if result.get("success"):
            try:
                elapsed = datetime.now() - slot_start.replace(tzinfo=None)
                covered_min = int(elapsed.total_seconds() // 60) + 2
            except Exception:
                covered_min = 10
            covered_min = min(max(10, covered_min), 180)  # ขั้นต่ำ 10 นาที, เพดาน 3 ชั่วโมง

            _run_blacklist_check(minutes=covered_min)
            _run_greenlist_check(minutes=5)
            _run_tax_check(minutes=5)
        else:
            logger.warning("⚠️ Skip blacklist/greenlist/tax check — vehicle sync failed this round")

    except Exception:
        logger.exception("❌ service_vehicle_5m job failed")


def _run_blacklist_check(minutes: int = 5):
    try:
        logger.info(f"🔍 Checking blacklist (last {minutes} min)")
        results = blacklist_service.check_blacklist_in_vehicle_pass(minutes=minutes)
        if results:
            logger.warning(
                f"🚨 พบ blacklist ผ่าน {len(results)} คัน: "
                f"{[r['plate_no'] for r in results]}"
            )
        else:
            logger.info("✅ ไม่พบ blacklist ผ่านในช่วงที่ตรวจ")
    except Exception:
        logger.exception("❌ Blacklist check failed")


def _run_greenlist_check(minutes: int = 5):
    try:
        logger.info(f"🔍 Checking greenlist (last {minutes} min)")
        results = greenlist_service.check_greenlist_in_vehicle_pass(minutes=minutes)
        if results:
            logger.info(
                f"✅ พบ greenlist ผ่าน {len(results)} คัน: "
                f"{[r['plate_no'] for r in results]}"
            )
        else:
            logger.info("✅ ไม่พบ greenlist ผ่านในช่วงที่ตรวจ")
    except Exception:
        logger.exception("❌ Greenlist check failed")


def _run_tax_check(minutes: int = 5):
    try:
        logger.info(f"🔍 Checking tax (last {minutes} min)")
        results = tax_service.check_tax_in_vehicle_pass(minutes=minutes)
        if results:
            logger.warning(
                f"🚨 พบรถค้างภาษี/ขาดต่อภาษีผ่าน {len(results)} คัน: "
                f"{[r['plate_no'] for r in results]}"
            )
        else:
            logger.info("✅ ไม่พบรถค้างภาษีผ่านในช่วงที่ตรวจ")
    except Exception:
        logger.exception("❌ Tax check failed")


def start_scheduler():
    global _scheduler_started
    if _scheduler_started:
        logger.warning("⚠️ Scheduler already running, skipping...")
        return
    _scheduler_started = True

    thread = threading.Thread(target=_scheduler_loop, daemon=True)
    thread.start()
    logger.info("🚀 Vehicle Scheduler started — synced to 5-minute clock slots")