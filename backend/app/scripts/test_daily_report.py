# backend/app/scripts/test_daily_report.py
"""
สคริปต์ทดสอบสร้างรายงาน PDF แบบเรียกตรงทันที (ไม่ต้องรอถึงเวลา scheduler จริง)
ขั้นตอนเหมือน scheduler จริง: เติม records ที่ขาด -> สร้าง PDF -> archive เข้า /app/generated_reports

วิธีรัน (จาก container backend):
    python scripts/test_daily_report.py                          # ใช้ "เมื่อวาน"
    python scripts/test_daily_report.py 2026-11-17               # ระบุวันที่เอง
    python scripts/test_daily_report.py 2026-11-17 --recompute   # คำนวณ records ของวันนั้นใหม่ทั้งหมดก่อนสร้าง PDF

--recompute ใช้หลังแก้โค้ดที่กระทบการสรุป records (เช่น CROSSING_LANE_OFFSET)
  - เขียนทับทุก slot ที่จบแล้วของวันนั้น (save_slot ลบของเดิมใน slot ก่อนเขียนใหม่ จึงรันซ้ำได้)
  - ปกติ backfill_day เติมเฉพาะ slot ที่ขาด ไม่แก้ slot ที่เขียนไปแล้วแต่ผิด
"""
import argparse
import logging
from datetime import datetime, time, timedelta
import sys

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(name)s - %(message)s",
)
logger = logging.getLogger(__name__)

from src.services.record_report import RecordReportService, ReportGenerationError
from src.scheduler.record_report_scheduler import (
    SLOT_MINUTES,
    SLOTS_PER_DAY,
    TZ,
    _archive_report,
    backfill_day,
    save_slot,
)


def recompute_day(day) -> int:
    """คำนวณ records ของวัน day ใหม่ทุก slot ที่จบแล้ว คืนจำนวน slot ที่เขียน"""
    now = datetime.now(TZ)
    day_start = datetime.combine(day, time.min, tzinfo=TZ)
    done = 0
    for i in range(SLOTS_PER_DAY):
        slot = day_start + timedelta(minutes=i * SLOT_MINUTES)
        if slot + timedelta(minutes=SLOT_MINUTES) > now:
            break  # ข้าม slot ที่ยังไม่จบ (กรณีระบุวันนี้)
        save_slot(slot)
        done += 1
    return done


def main():
    parser = argparse.ArgumentParser(description="ทดสอบสร้างรายงาน PDF รายวัน")
    parser.add_argument("date", nargs="?", help="วันที่ YYYY-MM-DD (ไม่ระบุ = เมื่อวาน)")
    parser.add_argument("--recompute", action="store_true",
                        help="คำนวณ records ของวันนั้นใหม่ทุก slot ก่อนสร้าง PDF")
    args = parser.parse_args()

    if args.date:
        target_day = datetime.strptime(args.date, "%Y-%m-%d").date()
    else:
        target_day = datetime.now(TZ).date() - timedelta(days=1)

    logger.info(f"🧪 ทดสอบสร้างรายงาน PDF สำหรับวันที่ {target_day.isoformat()}")

    service = RecordReportService()
    try:
        if args.recompute:
            written = recompute_day(target_day)
            logger.info(f"🔁 คำนวณ records ใหม่ {written} slot")
        else:
            filled = backfill_day(target_day)
            logger.info(f"🩹 เติม records {filled} slot")

        tmp_pdf_path = service.generate_daily_pdf(target_day)
        logger.info(f"✅ สร้างสำเร็จ (temp): {tmp_pdf_path}")

        _archive_report(tmp_pdf_path, target_day)
        logger.info("📦 archive เข้า /app/generated_reports เรียบร้อย")
        print(f"\n📄 ดูไฟล์ได้ที่: ./generated_reports/traffic_report_all_{target_day.isoformat()}.pdf\n")

    except ReportGenerationError as e:
        logger.error(f"❌ สร้างรายงานไม่สำเร็จ: {e}")
        sys.exit(1)


if __name__ == "__main__":
    main()