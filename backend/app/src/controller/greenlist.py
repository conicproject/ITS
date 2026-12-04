# backend/app/src/controller/greenlist.py
from typing import Optional
from fastapi import HTTPException, Body
from datetime import datetime, date
import logging
from src.schemas.greenlist import GreenlistCreate, GreenlistResponse, CheckGreenlistRequest
from src.services.greenlist import GreenlistService

logger = logging.getLogger(__name__)

class GreenlistController:
    def __init__(self):
        self.greenlist_svc = GreenlistService()

    def get_greenlist(self):
        try:
            return self.greenlist_svc.get_greenlist()
        except Exception as e:
            print("Get greenlist error:", str(e))
            raise HTTPException(status_code=500, detail="Internal server error")

    def insert_greenlist(self, payload: GreenlistCreate) -> GreenlistResponse:
        try:
            return self.greenlist_svc.insert_greenlist(payload.model_dump())
        except Exception as e:
            print("Insert greenlist error:", str(e))
            raise HTTPException(status_code=500, detail="Internal server error")

    def delete_greenlist(self, greenlist_id: int):
        try:
            return self.greenlist_svc.delete_greenlist(greenlist_id)
        except Exception as e:
            print("Delete greenlist error:", str(e))
            raise HTTPException(status_code=500, detail="Internal server error")

    def alert_greenlist_passing(self, license_plate: str):
        try:
            return self.greenlist_svc.alert_greenlist_passing(license_plate)
        except Exception as e:
            print("Check greenlist error:", str(e))
            raise HTTPException(status_code=500, detail="Internal server error")

    def check_greenlist_5m(self, payload: CheckGreenlistRequest):
        try:
            results = self.greenlist_svc.check_greenlist_in_vehicle_pass(payload.minutes)
            return {"matched_count": len(results), "alerts": results}
        except Exception as e:
            print("Check greenlist 5m error:", str(e))
            raise HTTPException(status_code=500, detail="Internal server error")

    async def search_greenlist(self, payload: dict = Body(...)):
        try:
            # 🔹 date parameter (วันเริ่มต้น) — รองรับ "today" หรือ "YYYY-MM-DD"
            raw_date = payload.get("date", "today")

            if raw_date == "today":
                search_date = date.today()
                logger.info(f"🔍 Searching greenlist for today: {search_date}")
            else:
                try:
                    search_date = datetime.strptime(raw_date, "%Y-%m-%d").date()
                    logger.info(f"🔍 Searching greenlist for date: {search_date}")
                except ValueError:
                    raise HTTPException(
                        status_code=400,
                        detail="Invalid date format. Use 'today' or 'YYYY-MM-DD'"
                    )

            # 🔹 end_date parameter (วันสิ้นสุด)
            raw_end_date = payload.get("end_date")
            search_end_date = None
            if raw_end_date:
                try:
                    search_end_date = datetime.strptime(raw_end_date, "%Y-%m-%d").date()
                except ValueError:
                    raise HTTPException(
                        status_code=400,
                        detail="Invalid end_date format. Use 'YYYY-MM-DD'"
                    )

                if search_end_date < search_date:
                    raise HTTPException(
                        status_code=400,
                        detail="end_date must not be earlier than date"
                    )

            plate_no = payload.get("plate_no") or payload.get("lpr")

            page = int(payload.get("page") or 1)
            page_size = int(payload.get("page_size") or 10)

            logger.debug(
                "📦 Greenlist search params: date=%s, end_date=%s, plate_no=%s, page=%s, page_size=%s",
                search_date, search_end_date, plate_no, page, page_size,
            )

            rows, total_count = self.greenlist_svc.search_greenlist(
                date=search_date,
                date_to=search_end_date,
                plate_no=plate_no,
                page=page,
                page_size=page_size,
            )

            return {
                "status": "success",
                "data": rows,
                "count": total_count,
                "page": page,
                "page_size": page_size,
                "filters": {
                    "date": str(search_date),
                    "end_date": str(search_end_date or search_date),
                    "plate_no": plate_no,
                }
            }

        except HTTPException:
            raise
        except Exception as e:
            logger.exception("❌ Error in search_greenlist controller:")
            raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")