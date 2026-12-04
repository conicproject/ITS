# backend/app/src/controller/hourly_report.py
"""
controller สำหรับหน้า dashboard installation-point.jsx
GET /reports/traffic/hourly?checkpoint_id=1&date=2026-11-18
ข้อมูลมาจากตาราง records (RecordReportService.get_hourly_report) และ fallback ไป vehicle_pass เมื่อ records ไม่ครบ
"""
import logging
from datetime import date as date_cls

from fastapi import HTTPException, Query

from src.services.record_report import RecordReportService, ReportGenerationError

logger = logging.getLogger(__name__)


class HourlyReportController:
    def __init__(self):
        self.service = RecordReportService()

    def get_hourly_report(
        self,
        checkpoint_id: int = Query(..., description="checkpoint_id จากตาราง checkpoint"),
        report_date: date_cls = Query(..., alias="date", description="YYYY-MM-DD"),
    ):
        """รายชั่วโมง x ทิศ x ประเภทรถ ของจุดและวันที่ระบุ (sync เพราะ service ใช้ psycopg2 -> FastAPI รันใน threadpool)"""
        try:
            return self.service.get_hourly_report(checkpoint_id, report_date)
        except ReportGenerationError as e:
            raise HTTPException(status_code=404, detail=str(e))
        except Exception:
            logger.exception("❌ hourly report ล้มเหลว (checkpoint_id=%s date=%s)", checkpoint_id, report_date)
            raise HTTPException(status_code=500, detail="โหลดข้อมูลไม่สำเร็จ")