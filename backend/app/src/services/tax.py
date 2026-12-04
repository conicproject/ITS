# backend/app/src/services/tax.py
from src.repositories.tax import TaxRepository
import logging

logger = logging.getLogger(__name__)

class TaxService:
    def __init__(self):
        self.tax_repo = TaxRepository()

    def get_tax(self):
        return self.tax_repo.get_tax()

    def insert_tax(self, tax_data: dict):
        return self.tax_repo.insert_tax(tax_data)

    def delete_tax(self, tax_id: int):
        return self.tax_repo.delete_tax(tax_id)

    def alert_tax_passing(self, license_plate: str):
        return self.tax_repo.alert_tax_passing(license_plate)

    def check_tax_in_vehicle_pass(self, minutes: int = 5):
        return self.tax_repo.check_tax_in_vehicle_pass(minutes)

    def search_tax(self, date, date_to=None, plate_no=None, page=1, page_size=10):
        try:
            page = max(int(page or 1), 1)
            page_size = min(max(int(page_size or 10), 1), 100)
            offset = (page - 1) * page_size

            logger.info(
                "🔍 Searching tax with: date=%s, date_to=%s, plate_no=%s, page=%s, page_size=%s",
                date, date_to, plate_no, page, page_size,
            )

            rows, total_count = self.tax_repo.search_tax(
                date=date,
                date_to=date_to,
                plate_no=plate_no,
                limit=page_size,
                offset=offset,
            )

            if not rows:
                logger.info("⏳ No results found for tax search criteria")
                return [], 0

            logger.info(f"✅ Found {len(rows)} rows on page {page} (total match = {total_count})")
            return rows, total_count

        except Exception:
            logger.exception("❌ Error in search_tax service:")
            raise