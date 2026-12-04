# backend/app/src/repositories/greenlist.py
from src.connection.postgres import PostgresConnection
import logging
from datetime import datetime, timedelta
logger = logging.getLogger(__name__)

class GreenlistRepository:
    def __init__(self):
        self.conn = PostgresConnection()

    def get_greenlist(self):
        query = """
            SELECT id, department_id, license_plate, plate_province,
                color, type, special_type_id, note, created_date
            FROM greenlists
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

    def insert_greenlist(self, greenlist_data: dict):
        query = """
            INSERT INTO greenlists (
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
            "department_id":   greenlist_data.get("department_id"),
            "license_plate":   greenlist_data.get("license_plate"),
            "plate_province":  greenlist_data.get("plate_province"),
            "color":           greenlist_data.get("color"),
            "type":            greenlist_data.get("type"),
            "special_type_id": greenlist_data.get("special_type_id"),
            "note":            greenlist_data.get("note", ""),
        }
        conn = None
        cur  = None
        try:
            conn = self.conn.get_connection()
            cur  = conn.cursor()
            cur.execute(query, params)
            new_id = cur.fetchone()[0]
            conn.commit()
            return {"id": new_id, "message": "Greenlist record inserted successfully"}
        except Exception as e:
            if conn: conn.rollback()
            raise e
        finally:
            if cur:  cur.close()
            if conn: conn.close()

    def delete_greenlist(self, greenlist_id: int):
        query = "DELETE FROM greenlists WHERE id = %(id)s RETURNING id"
        conn = None
        cur  = None
        try:
            conn = self.conn.get_connection()
            cur  = conn.cursor()
            cur.execute(query, {"id": greenlist_id})
            deleted = cur.fetchone()
            conn.commit()
            if not deleted:
                raise ValueError(f"ID {greenlist_id} not found")
            return {"id": greenlist_id, "message": "Deleted successfully"}
        except Exception as e:
            if conn: conn.rollback()
            raise e
        finally:
            if cur:  cur.close()
            if conn: conn.close()

    def alert_greenlist_passing(self, license_plate: str):
        query = """
            SELECT id, department_id, license_plate, plate_province,
                color, type, special_type_id, note, created_date
            FROM greenlists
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

    def check_greenlist_in_vehicle_pass(self, minutes: int = 10):
        # 🔄 หา "รถที่ผ่านแต่ป้ายทะเบียนไม่ตรงกับ greenlists" (LEFT JOIN + gl.id IS NULL)
        # ตรงข้ามกับ blacklist/tax ที่หารถที่ "ตรง" (INNER JOIN)
        # ผลคือ greenlist_id จะเป็น NULL เสมอในผลลัพธ์ชุดนี้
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
                cp.latitude,
                cp.longtitude
            FROM vehicle_pass vp
            LEFT JOIN greenlists gl
                ON vp.plate_no = gl.license_plate
            LEFT JOIN vehicle_url vu
                ON vu.pass_id = vp.pass_id
            LEFT JOIN checkpoint cp
                ON cp.checkpoint_id = vp.crossing_id
            WHERE vp.pass_time >= NOW() - (%(minutes)s || ' minutes')::INTERVAL
            AND vp.pass_time <= NOW()
            AND gl.id IS NULL
            AND vp.vehicle_type = 'truck'
            ORDER BY vp.pass_time DESC
        """
        # ✅ ใช้ pass_id เป็น conflict target แทน id ที่ generate เอง
        # ต้องมี: ALTER TABLE greenlists_passing ADD CONSTRAINT greenlists_passing_pass_id_key UNIQUE (pass_id);
        insert_query = """
            INSERT INTO greenlists_passing (
                greenlist_id, pass_id, plate_url, image_url,
                plate_no, province, checkpoint, latitude, longtitude,
                direction, pass_time, type, color, status
            )
            VALUES (
                %(greenlist_id)s, %(pass_id)s, %(plate_url)s, %(image_url)s,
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

            logger.info(f"🔍 found {len(results)} non-matching plates, attempting insert...")

            inserted_count = 0
            for r in results:
                try:
                    cur.execute(insert_query, {
                        "greenlist_id": r.get("greenlist_id"),  # จะเป็น None เสมอ เพราะเลือกเฉพาะรถที่ไม่ตรงกับ greenlists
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
                        # ใช้ประเภท/สีที่ตรวจจับได้จริงตอนผ่านกล้อง แทนการดึงจาก greenlists (ซึ่งจะว่างเสมอ)
                        "type":         r.get("vehicle_type"),
                        "color":        r.get("vehicle_color"),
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
        # 🔄 ตัด "greenlist_id IS NOT NULL" ออก เพราะตอนนี้ greenlist_id เป็น NULL เสมอทุกแถวใน greenlists_passing
        conditions = ["pass_time >= %s", "pass_time < %s"]
        params = [date_from, date_to + timedelta(days=1)]

        if plate_no:
            conditions.append("plate_no ILIKE %s")
            params.append(f"%{plate_no}%")

        return " AND ".join(conditions), params

    def search_greenlist(self, date, date_to=None, plate_no=None, limit=10, offset=0):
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
                SELECT id, greenlist_id, pass_id, plate_url, image_url,
                       plate_no, province, checkpoint, latitude, longtitude,
                       direction, pass_time, type, color, rtsp_url, status,
                       COUNT(*) OVER() AS total_count
                FROM greenlists_passing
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
                logger.info("⏳ No data found for greenlist search criteria")
                return [], 0

            cols = [desc[0] for desc in cur.description]
            result = [dict(zip(cols, row)) for row in rows]

            # total_count เหมือนกันทุกแถว (window function) — ดึงจากแถวแรกแล้วเอาออกจาก dict ข้อมูล
            total_count = result[0]["total_count"]
            for r in result:
                r.pop("total_count", None)

            logger.info("✅ Found %s rows on this page (total match = %s)", len(result), total_count)
            return result, total_count

        except Exception:
            logger.exception("❌ Error searching greenlists_passing:")
            return [], 0
        finally:
            if cur:  cur.close()
            if conn: conn.close()