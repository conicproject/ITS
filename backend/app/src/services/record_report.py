# backend/app/src/services/record_report.py
import logging
import os
import tempfile
from datetime import datetime, date as date_cls
from typing import Tuple
from zoneinfo import ZoneInfo

from src.repositories.record_report import (
    RecordReportRepository,
    INBOUND_DIRECTION_KEY,
    OUTBOUND_DIRECTION_KEY,
    SLOTS_PER_DAY,
)
from src.utils.report_builder import empty_matrix, ROW_LABELS, render_report_pdf
from src.utils.report_tables import build_report_tables

logger = logging.getLogger(__name__)

# path ไปยังโฟลเดอร์ templates (backend/app/src/templates/vehicle_report_template.html)
TEMPLATE_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "templates")

# โฟลเดอร์เก็บรายงานรายวันที่ scheduler สร้างไว้ (ต้อง mount เป็น volume ใน Docker ไม่งั้นหายตอน restart)
DAILY_REPORT_DIR = os.getenv("DAILY_REPORT_DIR", "/app/generated_reports")

# ───────────── สำหรับหน้า dashboard (installation-point.jsx) ─────────────
TZ = ZoneInfo("Asia/Bangkok")
RECORD_SLOT_MINUTES = 5  # ต้องตรงกับ SLOT_MINUTES ใน scheduler

# จัดกลุ่ม vehicle_type (ค่าดิบ) -> 5 ประเภทของหน้า dashboard (pedestrian ถูกตัดออกตอนเก็บ/query แล้ว)
# ⚠️ pickupTruck / van / buggy เป็นการคาดเดาจากชื่อ ปรับได้ที่นี่ที่เดียว
DASH_TYPES = ["car", "motorcycle", "truck", "bus", "other"]
DASH_GROUP = {
    "vehicle": "car", "SUVMPV": "car", "pickupTruck": "car", "van": "car",
    "twoWheelVehicle": "motorcycle",
    "truck": "truck",
    "largeBus": "bus",
}  # buggy, threeWheelVehicle, ค่าว่าง/ไม่รู้จัก -> "other"


def archived_report_path(report_date: date_cls) -> str:
    """path ของรายงานรายวันที่เก็บถาวร (ใช้ร่วมกันระหว่าง service, controller, scheduler)"""
    return os.path.join(DAILY_REPORT_DIR, f"traffic_report_all_{report_date.isoformat()}.pdf")


class ReportGenerationError(Exception):
    """โยนขึ้นเมื่อสร้าง PDF ไม่สำเร็จ ให้ controller จับแล้วแปลงเป็น HTTP error ที่เหมาะสม"""
    pass


class RecordReportService:
    def __init__(self):
        self.repo = RecordReportRepository()

    def _rows_to_matrices(self, rows):
        """แปลงผลลัพธ์จาก DB (list of dict) ให้เป็น matrix 4x24 สำหรับ inbound/outbound"""
        inbound = empty_matrix()
        outbound = empty_matrix()

        for r in rows:
            hour = int(r["hour"])
            bin_index = int(r["bin_index"])  # 0..3
            if not (0 <= hour < 24 and 0 <= bin_index < len(ROW_LABELS)):
                logger.warning("⚠️ พบ hour/bin_index ผิดปกติ ข้าม: %s", r)
                continue
            row_label = ROW_LABELS[bin_index]
            inbound[row_label][hour] = int(r.get("inbound_vol") or 0)
            outbound[row_label][hour] = int(r.get("outbound_vol") or 0)

        return inbound, outbound

    def get_or_generate_daily_pdf(self, report_date: date_cls, force: bool = False) -> Tuple[str, bool]:
        """คืน (path, is_temp)
        - มีไฟล์ที่ scheduler เก็บไว้ และ force=False -> ส่งไฟล์นั้นเลย (is_temp=False ห้ามลบ)
        - ไม่มี หรือ force=True -> สร้างใหม่ (is_temp=True ให้ผู้เรียกลบหลังส่งเสร็จ)
        """
        if not force:
            archived = archived_report_path(report_date)
            if self._looks_like_valid_pdf(archived):
                logger.info("♻️ ใช้รายงานที่เก็บไว้แล้ว: %s", archived)
                return archived, False
            logger.info("🆕 ไม่พบรายงานที่เก็บไว้ สร้างใหม่: %s", report_date)
        else:
            logger.info("🔁 force=True สร้างรายงานใหม่: %s", report_date)

        return self.generate_daily_pdf(report_date), True

    def generate_daily_pdf(self, report_date: date_cls) -> str:
        """สร้างรายงาน PDF รายวัน รวมทุก checkpoint ในไฟล์เดียว
        แต่ละจุดมีหลายหน้า: หน้า 1 (ช่วงเวลา), หน้า 2 (ประเภทรถ), หน้า 3+ (ช่องจราจร)
        คืนค่าเป็น path ของไฟล์ที่สร้างเสร็จแล้ว (อยู่ใน temp dir)"""
        logger.info("📄 Generating daily traffic report for ALL checkpoints: date=%s", report_date)

        checkpoints = self.repo.get_all_checkpoints()
        if not checkpoints:
            raise ReportGenerationError("ไม่พบจุดติดตั้ง (checkpoint) ในระบบ")

        final_path = os.path.join(
            tempfile.gettempdir(),
            f"traffic_report_all_{report_date.isoformat()}.pdf",
        )

        tmp_fd, tmp_path = tempfile.mkstemp(
            suffix=".pdf",
            prefix=f"traffic_report_all_{report_date.isoformat()}_",
            dir=tempfile.gettempdir(),
        )
        os.close(tmp_fd)  # เปิดไว้แค่เพื่อจองชื่อไฟล์ ให้ weasyprint เปิดเขียนเองอีกที

        try:
            # ดึง PCU จากตาราง vehicle_type ครั้งเดียวต่อรายงาน (ถ้าดึงไม่ได้ จะใช้ค่าสำรองใน TYPE_MAP)
            pcu_map = self.repo.get_vehicle_type_pcu()

            # ใช้ข้อมูลที่สรุปไว้ใน records เมื่อวันนั้นครบ 288 slot (scheduler เรียก backfill_day ก่อนแล้ว)
            # ถ้าไม่ครบ (เช่น วันเก่าก่อนมี records หรือวันนี้ที่ยังไม่จบ) -> fallback ไป vehicle_pass เหมือนเดิม
            use_records = self.repo.count_record_slots(report_date) >= SLOTS_PER_DAY
            logger.info("📚 แหล่งข้อมูลรายงาน %s: %s", report_date,
                        "records" if use_records else "vehicle_pass (records ยังไม่ครบ)")

            checkpoint_sections = []
            for cp in checkpoints:
                if not cp["area_prefixes"]:
                    logger.warning(
                        "⚠️ checkpoint_id=%s (%s) ยังไม่มี mapping ในตาราง checkpoint_area "
                        "→ หน้านี้จะเป็น 0 ทั้งหมด",
                        cp["checkpoint_id"], cp["checkpoint_name"],
                    )

                # หน้า 1
                if use_records:
                    rows = self.repo.get_records_hourly_bin_matrix(cp["checkpoint_id"], report_date)
                else:
                    rows = self.repo.get_hourly_bin_matrix(cp["area_prefixes"], report_date)
                inbound_matrix, outbound_matrix = self._rows_to_matrices(rows)

                # หน้า 2-4
                if use_records:
                    count_rows = self.repo.get_records_class_lane_counts(cp["checkpoint_id"], report_date)
                else:
                    count_rows = self.repo.get_class_lane_counts(cp["area_prefixes"], report_date)
                tables = build_report_tables(
                    count_rows,
                    INBOUND_DIRECTION_KEY,
                    OUTBOUND_DIRECTION_KEY,
                    pcu_override=pcu_map,
                )

                checkpoint_sections.append({
                    "checkpoint_name": cp["checkpoint_name"],
                    "road_name": cp["road_name"],
                    "inbound_matrix": inbound_matrix,
                    "outbound_matrix": outbound_matrix,
                    **tables,
                })

            render_report_pdf(
                template_dir=TEMPLATE_DIR,
                output_path=tmp_path,
                report_date=report_date,
                checkpoints=checkpoint_sections,
            )

            # เช็คว่าไฟล์ที่เพิ่งเขียนหน้าตาเป็น PDF จริง (header %PDF-) และไม่ว่างเปล่า
            if not self._looks_like_valid_pdf(tmp_path):
                raise ReportGenerationError(
                    f"ไฟล์ที่ render ออกมาไม่ใช่ PDF ที่ถูกต้อง (date={report_date})"
                )

            os.replace(tmp_path, final_path)  # atomic move ภายใน filesystem เดียวกัน (temp dir เดิม)
            logger.info("✅ Report generated at %s (%s checkpoints)", final_path, len(checkpoints))
            return final_path

        except Exception:
            logger.exception("❌ Error generating daily report (date=%s)", report_date)
            self._cleanup(tmp_path)
            raise ReportGenerationError(f"สร้างรายงานไม่สำเร็จ (date={report_date})")

    # ───────────────────────── dashboard ─────────────────────────
    def _dashboard_use_records(self, report_date: date_cls, now: datetime) -> bool:
        """เลือกแหล่งข้อมูลของหน้า dashboard
        - วันที่ผ่านมาแล้ว: ใช้ records เมื่อครบ 288 slot (ไม่ครบ = ข้อมูลขาด ใช้ vehicle_pass แทน จะได้ไม่ต่ำเกินจริง)
        - วันนี้: ใช้ records เมื่อ slot ที่จบแล้วถูกบันทึกครบ (เผื่อ slot ล่าสุดอีก 1 อัน เพราะบันทึกหลังจบ ~10 วินาที)
        """
        slots = self.repo.count_record_slots(report_date)
        if report_date == now.date():
            elapsed = (now.hour * 60 + now.minute) // RECORD_SLOT_MINUTES
            return slots > 0 and slots >= max(0, elapsed - 1)
        return slots >= SLOTS_PER_DAY

    def get_hourly_report(self, checkpoint_id: int, report_date: date_cls) -> dict:
        """ข้อมูลรายชั่วโมงแยกทิศ x ประเภทรถ สำหรับหน้า dashboard
        อ่านจากตาราง records เป็นหลัก (fallback ไป vehicle_pass เมื่อ records ไม่ครบ) ทั้งสองทางตัด pedestrian เหมือนกัน
        คืน {"source", "hourly": [ {"in": {...}, "out": {...}} | None x24 ]}
        ชั่วโมงที่ยังมาไม่ถึง (วันนี้) หรือวันในอนาคต = None
        หมายเหตุ: records อัปเดตทุก 5 นาที ชั่วโมงปัจจุบันจึงช้ากว่าเวลาจริงได้ไม่เกินราว 5 นาที"""
        cp = next((c for c in self.repo.get_all_checkpoints()
                   if c["checkpoint_id"] == checkpoint_id), None)
        if cp is None:
            raise ReportGenerationError(f"ไม่พบ checkpoint_id={checkpoint_id}")

        now = datetime.now(TZ)
        if report_date > now.date():
            last_hour = -1
        elif report_date == now.date():
            last_hour = now.hour
        else:
            last_hour = 23

        zero = lambda: {k: 0 for k in DASH_TYPES}
        hourly = [{"in": zero(), "out": zero()} if h <= last_hour else None for h in range(24)]

        def add(hour, vehicle_type, side, n):
            if 0 <= hour < 24 and hourly[hour] is not None:
                hourly[hour][side][DASH_GROUP.get(vehicle_type, "other")] += int(n)

        use_records = self._dashboard_use_records(report_date, now)
        if use_records:
            for r in self.repo.get_records_hourly_by_type(cp["checkpoint_id"], report_date):
                add(int(r["hour"]), r["vehicle_type"], "in", r["in_n"])
                add(int(r["hour"]), r["vehicle_type"], "out", r["out_n"])
        else:
            for r in self.repo.get_class_lane_counts(cp["area_prefixes"], report_date):
                if r["direction_index"] == INBOUND_DIRECTION_KEY:
                    add(int(r["hour"]), r["vehicle_type"], "in", r["n"])
                elif r["direction_index"] == OUTBOUND_DIRECTION_KEY:
                    add(int(r["hour"]), r["vehicle_type"], "out", r["n"])

        return {
            "source": "records" if use_records else "vehicle_pass",
            "checkpoint": {"id": cp["checkpoint_id"], "name": cp["checkpoint_name"], "road": cp["road_name"]},
            "date": report_date.isoformat(),
            "hourly": hourly,
        }

    @staticmethod
    def _looks_like_valid_pdf(path: str, min_bytes: int = 200) -> bool:
        try:
            size = os.path.getsize(path)
            if size < min_bytes:
                return False
            with open(path, "rb") as f:
                header = f.read(5)
            return header == b"%PDF-"
        except OSError:
            return False

    @staticmethod
    def _cleanup(path: str) -> None:
        try:
            if path and os.path.exists(path):
                os.remove(path)
        except OSError:
            logger.exception("⚠️ ลบไฟล์ temp ไม่สำเร็จ: %s", path)