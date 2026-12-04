# backend/app/src/repositories/tax.py
from src.connection.postgres import PostgresConnection
import logging
from datetime import datetime, timedelta
logger = logging.getLogger(__name__)

class TaxRepository:
    def __init__(self):
        self.conn = PostgresConnection()

    def get_tax(self):
        query = """
            SELECT id, department_id, license_plate, plate_province,
                color, type, special_type_id, note, created_date
            FROM taxs
            ORDER BY id DESC
        """
        conn = None
        cur  = None
        try:
            conn = self.conn.get_connection()
            cur  = conn.cursor()
            cur.execute(query)
            rows = cur.fetchall()
            cols = [desc[0] for desc in cur.description]
            return [dict(zip(cols, row)) for row in rows]
        except Exception as e:
            raise e
        finally:
            if cur:  cur.close()
            if conn: conn.close()

    def insert_tax(self, tax_data: dict):
        query = """
            INSERT INTO taxs (
                department_id, license_plate, plate_province,
                color, type, special_type_id, note, created_date
            )
            VALUES (
                %(department_id)s, %(license_plate)s, %(plate_province)s,
                %(color)s, %(type)s, %(special_type_id)s, %(note)s, CURRENT_DATE
            )
            RETURNING id
        """
        params = {
            "department_id":   tax_data.get("department_id"),
            "license_plate":   tax_data.get("license_plate"),
            "plate_province":  tax_data.get("plate_province"),
            "color":           tax_data.get("color"),
            "type":            tax_data.get("type"),
            "special_type_id": tax_data.get("special_type_id"),
            "note":            tax_data.get("note", ""),
        }
        conn = None
        cur  = None
        try:
            conn = self.conn.get_connection()
            cur  = conn.cursor()
            cur.execute(query, params)
            new_id = cur.fetchone()[0]
            conn.commit()
            return {"id": new_id, "message": "Tax record inserted successfully"}
        except Exception as e:
            if conn: conn.rollback()
            raise e
        finally:
            if cur:  cur.close()
            if conn: conn.close()

    def delete_tax(self, tax_id: int):
        query = "DELETE FROM taxs WHERE id = %(id)s RETURNING id"
        conn = None
        cur  = None
        try:
            conn = self.conn.get_connection()
            cur  = conn.cursor()
            cur.execute(query, {"id": tax_id})
            deleted = cur.fetchone()
            conn.commit()
            if not deleted:
                raise ValueError(f"ID {tax_id} not found")
            return {"id": tax_id, "message": "Deleted successfully"}
        except Exception as e:
            if conn: conn.rollback()
            raise e
        finally:
            if cur:  cur.close()
            if conn: conn.close()

    def alert_tax_passing(self, license_plate: str):
        query = """
            SELECT id, department_id, license_plate, plate_province,
                color, type, special_type_id, note, created_date
            FROM taxs
            WHERE license_plate = %(license_plate)s
        """
        conn = None
        cur  = None
        try:
            conn = self.conn.get_connection()
            cur  = conn.cursor()
            cur.execute(query, {"license_plate": license_plate})
            row = cur.fetchone()
            if row:
                cols = [desc[0] for desc in cur.description]
                return dict(zip(cols, row))
            return None
        except Exception as e:
            raise e
        finally:
            if cur:  cur.close()
            if conn: conn.close()

    def check_tax_in_vehicle_pass(self, minutes: int = 10):
        query = """
            SELECT
                vp.pass_id,
                vp.plate_no,
                vp.plate_province,
                vp.pass_time,
                vp.crossing_id,
                vp.vehicle_type,
                vp.vehicle_color,
                vp.direction_index,
                vu.plate_pic_url,
                vu.image_path,
                tx.id               AS tax_id,
                tx.color            AS tx_color,
                tx.type             AS tx_type,
                cp.checkpoint_nickname,
                cp.latitude,
                cp.longtitude
            FROM vehicle_pass vp
            INNER JOIN taxs tx
                ON vp.plate_no = tx.license_plate
            LEFT JOIN vehicle_url vu
                ON vu.pass_id = vp.pass_id
            LEFT JOIN checkpoint cp
                ON cp.checkpoint_id = vp.crossing_id
            WHERE vp.pass_time >= NOW() - (%(minutes)s || ' minutes')::INTERVAL
            AND vp.pass_time <= NOW()
            ORDER BY vp.pass_time DESC
        """
        # ✅ ใช้ pass_id เป็น conflict target — ต้องมี taxs_passing_pass_id_key UNIQUE (pass_id) แล้ว (ดูข้อ 4 ของ SQL migration)
        insert_query = """
            INSERT INTO taxs_passing (
                tax_id, pass_id, plate_url, image_url,
                plate_no, province, checkpoint, latitude, longtitude,
                direction, pass_time, type, color, status
            )
            VALUES (
                %(tax_id)s, %(pass_id)s, %(plate_url)s, %(image_url)s,
                %(plate_no)s, %(province)s, %(checkpoint)s, %(latitude)s, %(longtitude)s,
                %(direction)s, %(pass_time)s, %(type)s, %(color)s, 'new'
            )
            ON CONFLICT (pass_id) DO NOTHING
            RETURNING id
        """
        conn = None
        cur  = None
        try:
            conn = self.conn.get_connection()
            cur  = conn.cursor()

            cur.execute(query, {"minutes": minutes})
            rows = cur.fetchall()
            cols = [desc[0] for desc in cur.description]
            results = [dict(zip(cols, row)) for row in rows]

            logger.info(f"🔍 found {len(results)} matches, attempting insert...")

            inserted_count = 0
            for r in results:
                try:
                    cur.execute(insert_query, {
                        "tax_id":       r["tax_id"],
                        "pass_id":      r["pass_id"],
                        "plate_url":    r.get("plate_pic_url"),
                        "image_url":    r.get("image_path"),
                        "plate_no":     r["plate_no"],
                        "province":     r.get("plate_province"),
                        "checkpoint":   r.get("checkpoint_nickname"),
                        "latitude":     str(r.get("latitude") or ""),
                        "longtitude":   str(r.get("longtitude") or ""),
                        "direction":    r.get("direction_index"),
                        "pass_time":    r["pass_time"],
                        "type":         r.get("tx_type"),
                        "color":        r.get("tx_color"),
                    })
                    if cur.fetchone():
                        inserted_count += 1
                        logger.info(f"✅ insert success pass_id={r['pass_id']}")
                    else:
                        logger.info(f"⏭️ skip duplicate pass_id={r['pass_id']}")
                except Exception as insert_err:
                    logger.error(f"❌ insert failed: {insert_err}")
                    raise

            conn.commit()
            logger.info(f"✅ commit done — {inserted_count} new rows inserted")
            return results

        except Exception as e:
            logger.error(f"❌ ERROR: {e}")
            if conn:
                conn.rollback()
            raise e
        finally:
            if cur:  cur.close()
            if conn: conn.close()

    def _build_search_conditions(self, date_from, date_to, plate_no):
        conditions = ["tax_id IS NOT NULL", "pass_time >= %s", "pass_time < %s"]
        params = [date_from, date_to + timedelta(days=1)]

        if plate_no:
            conditions.append("plate_no ILIKE %s")
            params.append(f"%{plate_no}%")

        return " AND ".join(conditions), params

    def search_tax(self, date, date_to=None, plate_no=None, limit=10, offset=0):
        conn = None
        cur  = None

        limit = min(int(limit or 10), 100)
        offset = max(int(offset or 0), 0)
        date_to = date_to or date

        try:
            conn = self.conn.get_connection()
            cur  = conn.cursor()

            where_clause, params = self._build_search_conditions(date, date_to, plate_no)

            sql = f"""
                SELECT id, tax_id, pass_id, plate_url, image_url,
                       plate_no, province, checkpoint, latitude, longtitude,
                       direction, pass_time, type, color, rtsp_url, status,
                       COUNT(*) OVER() AS total_count
                FROM taxs_passing
                WHERE {where_clause}
                ORDER BY pass_time DESC
                LIMIT %s OFFSET %s
            """

            query_params = params + [limit, offset]
            logger.debug("🔎 SQL: %s", sql)
            logger.debug("📦 PARAMS: %s", query_params)

            cur.execute(sql, query_params)
            rows = cur.fetchall()

            if not rows:
                logger.info("⏳ No data found for tax search criteria")
                return [], 0

            cols = [desc[0] for desc in cur.description]
            result = [dict(zip(cols, row)) for row in rows]

            total_count = result[0]["total_count"]
            for r in result:
                r.pop("total_count", None)

            logger.info("✅ Found %s rows on this page (total match = %s)", len(result), total_count)
            return result, total_count

        except Exception:
            logger.exception("❌ Error searching taxs_passing:")
            return [], 0
        finally:
            if cur:  cur.close()
            if conn: conn.close()