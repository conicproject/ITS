# backend/app/src/services/greenlist.py
from src.repositories.greenlist import GreenlistRepository
import logging

logger = logging.getLogger(__name__)

class GreenlistService:
    def __init__(self):
        self.greenlist_repo = GreenlistRepository()

    def get_greenlist(self):
        return self.greenlist_repo.get_greenlist()

    def insert_greenlist(self, greenlist_data: dict):
        return self.greenlist_repo.insert_greenlist(greenlist_data)

    def delete_greenlist(self, greenlist_id: int):
        return self.greenlist_repo.delete_greenlist(greenlist_id)

    def alert_greenlist_passing(self, license_plate: str):
        return self.greenlist_repo.alert_greenlist_passing(license_plate)

    def check_greenlist_in_vehicle_pass(self, minutes: int = 5):
        return self.greenlist_repo.check_greenlist_in_vehicle_pass(minutes)

    def search_greenlist(self, date, date_to=None, plate_no=None, page=1, page_size=10):
        try:
            page = max(int(page or 1), 1)
            page_size = min(max(int(page_size or 10), 1), 100)
            offset = (page - 1) * page_size

            logger.info(
                "🔍 Searching greenlist with: date=%s, date_to=%s, plate_no=%s, page=%s, page_size=%s",
                date, date_to, plate_no, page, page_size,
            )

            rows, total_count = self.greenlist_repo.search_greenlist(
                date=date,
                date_to=date_to,
                plate_no=plate_no,
                limit=page_size,
                offset=offset,
            )

            if not rows:
                logger.info("⏳ No results found for greenlist search criteria")
                return [], 0

            logger.info(f"✅ Found {len(rows)} rows on page {page} (total match = {total_count})")
            return rows, total_count

        except Exception:
            logger.exception("❌ Error in search_greenlist service:")
            raise