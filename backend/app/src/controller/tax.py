# backend/app/src/controller/tax.py
from typing import Optional
from fastapi import HTTPException, Body
from datetime import datetime, date
import logging
from src.schemas.tax import TaxCreate, TaxResponse, CheckTaxRequest
from src.services.tax import TaxService

logger = logging.getLogger(__name__)

class TaxController:
    def __init__(self):
        self.tax_svc = TaxService()

    def get_tax(self):
        try:
            return self.tax_svc.get_tax()
        except Exception as e:
            print("Get tax error:", str(e))
            raise HTTPException(status_code=500, detail="Internal server error")

    def insert_tax(self, payload: TaxCreate) -> TaxResponse:
        try:
            return self.tax_svc.insert_tax(payload.model_dump())
        except Exception as e:
            print("Insert tax error:", str(e))
            raise HTTPException(status_code=500, detail="Internal server error")

    def delete_tax(self, tax_id: int):
        try:
            return self.tax_svc.delete_tax(tax_id)
        except Exception as e:
            print("Delete tax error:", str(e))
            raise HTTPException(status_code=500, detail="Internal server error")

    def alert_tax_passing(self, license_plate: str):
        try:
            return self.tax_svc.alert_tax_passing(license_plate)
        except Exception as e:
            print("Check tax error:", str(e))
            raise HTTPException(status_code=500, detail="Internal server error")

    def check_tax_5m(self, payload: CheckTaxRequest):
        try:
            results = self.tax_svc.check_tax_in_vehicle_pass(payload.minutes)
            return {"matched_count": len(results), "alerts": results}
        except Exception as e:
            print("Check tax 5m error:", str(e))
            raise HTTPException(status_code=500, detail="Internal server error")

    async def search_tax(self, payload: dict = Body(...)):
        try:
            raw_date = payload.get("date", "today")

            if raw_date == "today":
                search_date = date.today()
                logger.info(f"🔍 Searching tax for today: {search_date}")
            else:
                try:
                    search_date = datetime.strptime(raw_date, "%Y-%m-%d").date()
                    logger.info(f"🔍 Searching tax for date: {search_date}")
                except ValueError:
                    raise HTTPException(
                        status_code=400,
                        detail="Invalid date format. Use 'today' or 'YYYY-MM-DD'"
                    )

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
                "📦 Tax search params: date=%s, end_date=%s, plate_no=%s, page=%s, page_size=%s",
                search_date, search_end_date, plate_no, page, page_size,
            )

            rows, total_count = self.tax_svc.search_tax(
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
            logger.exception("❌ Error in search_tax controller:")
            raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")