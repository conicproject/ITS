# backend/app/src/controller/record_report.py
import logging
import os
from datetime import datetime

from fastapi import Query, HTTPException
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from src.services.record_report import RecordReportService, ReportGenerationError

logger = logging.getLogger(__name__)


class RecordReportController:
    def __init__(self):
        self.service = RecordReportService()

    async def get_daily_report_pdf(
        self,
        date: str = Query(..., description="วันที่รายงาน รูปแบบ YYYY-MM-DD เช่น 2026-08-31"),
        force: bool = Query(False, description="true = ข้ามไฟล์ที่เก็บไว้ แล้วสร้างรายงานใหม่"),
    ):
        try:
            report_date = datetime.strptime(date, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="รูปแบบวันที่ไม่ถูกต้อง ต้องเป็น YYYY-MM-DD")

        # DatePicker ฝั่ง frontend บังคับเลือกได้แค่วันที่ผ่านมาแล้ว (ไม่รวมวันนี้/อนาคต)
        # กันซ้ำอีกชั้นฝั่ง backend เผื่อมีการยิง API ตรง ๆ
        if report_date >= datetime.now().date():
            raise HTTPException(status_code=400, detail="เลือกได้เฉพาะวันที่ผ่านมาแล้วเท่านั้น")

        # ไม่ต้องรับ checkpoint_id อีกต่อไป — รายงานรวมทุกจุดติดตั้งที่มีในระบบไว้ในไฟล์เดียว
        try:
            pdf_path, is_temp = self.service.get_or_generate_daily_pdf(report_date, force=force)
        except ReportGenerationError as e:
            logger.error("Report generation failed: %s", e)
            raise HTTPException(status_code=500, detail=str(e))

        filename = f"traffic_report_all_{date}.pdf"

        # ลบเฉพาะไฟล์ temp ที่เพิ่งสร้างใหม่ ห้ามลบไฟล์ที่ scheduler เก็บถาวรไว้
        cleanup_task = BackgroundTask(self._remove_file, pdf_path) if is_temp else None

        return FileResponse(
            pdf_path,
            media_type="application/pdf",
            filename=filename,
            background=cleanup_task,
        )

    @staticmethod
    def _remove_file(path: str) -> None:
        try:
            if path and os.path.exists(path):
                os.remove(path)
        except OSError:
            logger.exception("⚠️ ลบไฟล์รายงาน temp ไม่สำเร็จ: %s", path)