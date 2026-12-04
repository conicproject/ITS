# backend/app/src/repositories/record_report.py
import logging
from datetime import datetime, timedelta, date as date_cls
from typing import List

from src.connection.postgres import PostgresConnection

logger = logging.getLogger(__name__)

INBOUND_DIRECTION_KEY = "eastWest"
OUTBOUND_DIRECTION_KEY = "westEast"

# ─────────────────────────────────────────────────────────────
# area_code (8 ตัวแรก) ของ vehicle_pass -> checkpoint อ่านจากตาราง checkpoint_area ใน DB
# (สร้างด้วย sql/checkpoint_area.sql) เพิ่ม/แก้จุดโดย INSERT/UPDATE ตารางนั้น ไม่ต้องแก้โค้ด
# ─────────────────────────────────────────────────────────────
AREA_PREFIX_LEN = 8

# records เก็บทุก 5 นาที -> 288 slot ต่อวัน (time_range_id 1..288) ใช้ตัดสินว่าวันนั้น "ครบ" พอจะทำรายงานจาก records
SLOTS_PER_DAY = 288


class RecordReportRepository:
    """
    ตาราง checkpoint เป็นตัวกำหนดจำนวนหน้ารายงาน (1 แถว = 1 หน้า)
    ส่วนข้อมูลใน vehicle_pass โยงเข้ากับ checkpoint ผ่าน area_code
    ตามตาราง checkpoint_area
    """

    def __init__(self):
        self.postgres_conn = PostgresConnection()

    def get_all_checkpoints(self):
        """
        คืนรายการจุดตรวจทั้งหมดจากตาราง checkpoint (เรียงตาม checkpoint_id)
        แต่ละจุดมี area_prefixes = list ของ area_code (8 ตัวแรก) จากตาราง checkpoint_area
        (ถ้ายังไม่ได้ map จะเป็น list ว่าง -> หน้านั้นจะเป็น 0 ทั้งหมด)
        """
        sql = """
            SELECT ch.checkpoint_id,
                   COALESCE(ch.checkpoint_nickname, ch.checkpoint_nameth, ch.checkpoint_name) AS checkpoint_name,
                   COALESCE(r.road_name, '-') AS road_name,
                   COALESCE(
                       array_agg(ca.area_prefix ORDER BY ca.area_prefix)
                           FILTER (WHERE ca.area_prefix IS NOT NULL),
                       '{}'
                   ) AS area_prefixes
            FROM checkpoint ch
            LEFT JOIN road r ON r.road_id = ch.road_id
            LEFT JOIN checkpoint_area ca ON ca.checkpoint_id = ch.checkpoint_id
            GROUP BY ch.checkpoint_id, ch.checkpoint_nickname, ch.checkpoint_nameth,
                     ch.checkpoint_name, r.road_name
            ORDER BY ch.checkpoint_id
        """

        conn = None
        cursor = None
        try:
            conn = self.postgres_conn.get_connection()
            cursor = conn.cursor()
            cursor.execute(sql)
            result = [
                {
                    "checkpoint_id": cid,
                    "checkpoint_name": name or f"Checkpoint {cid}",
                    "road_name": road,
                    "area_prefixes": list(prefixes),
                }
                for cid, name, road, prefixes in cursor.fetchall()
            ]
            logger.info("📍 get_all_checkpoints → %s จุด", len(result))
            return result
        except Exception:
            logger.exception("❌ Error fetching checkpoint list")
            return []
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    def get_hourly_bin_matrix(self, area_prefixes: List[str], day: date_cls):
        """
        นับปริมาณรถแยกตามชั่วโมง x ช่วง 15 นาที x ทิศทาง ของวันที่ระบุ
        area_prefixes: list ของ area_code (8 ตัวแรก) ที่ผูกกับจุดตรวจนั้น ๆ
        """
        if not area_prefixes:
            return []

        day_start = datetime.combine(day, datetime.min.time())
        day_end = day_start + timedelta(days=1)

        sql = """
            SELECT
                EXTRACT(HOUR FROM pass_time)::int AS hour,
                (EXTRACT(MINUTE FROM pass_time)::int / 15) AS bin_index,
                COUNT(*) FILTER (WHERE direction_index = %(in_key)s)  AS inbound_vol,
                COUNT(*) FILTER (WHERE direction_index = %(out_key)s) AS outbound_vol
            FROM vehicle_pass
            WHERE pass_time >= %(day_start)s
              AND pass_time <  %(day_end)s
              AND LEFT(area_code, %(prefix_len)s) = ANY(%(areas)s)
            GROUP BY hour, bin_index
            ORDER BY hour, bin_index
        """

        conn = None
        cursor = None
        try:
            conn = self.postgres_conn.get_connection()
            cursor = conn.cursor()
            cursor.execute(sql, {
                "in_key": INBOUND_DIRECTION_KEY,
                "out_key": OUTBOUND_DIRECTION_KEY,
                "areas": area_prefixes,
                "prefix_len": AREA_PREFIX_LEN,
                "day_start": day_start,
                "day_end": day_end,
            })
            columns = [c[0] for c in cursor.description]
            rows = [dict(zip(columns, r)) for r in cursor.fetchall()]
            logger.info(
                "📊 get_hourly_bin_matrix areas=%s day=%s → %s bins",
                area_prefixes, day, len(rows),
            )
            return rows
        except Exception:
            logger.exception("❌ Error fetching hourly bin matrix (areas=%s)", area_prefixes)
            return []
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # ───────────────────────── ใหม่ ─────────────────────────
    def get_class_lane_counts(self, area_prefixes: List[str], day: date_cls):
        """
        นับรถแยก ชั่วโมง x ทิศ x กล้อง(crossing) x ช่อง x ประเภทรถ ของวันที่ระบุ
        ใช้ผลชุดเดียวสร้างทั้งหน้า 2 (แยกประเภท) และหน้า 3-4 (แยกช่อง)
        """
        if not area_prefixes:
            return []

        day_start = datetime.combine(day, datetime.min.time())
        day_end = day_start + timedelta(days=1)

        sql = """
            SELECT
                EXTRACT(HOUR FROM pass_time)::int AS hour,
                direction_index,
                crossing_index_code,
                lane_no,
                vehicle_type,
                COUNT(*) AS n
            FROM vehicle_pass
            WHERE pass_time >= %(day_start)s
              AND pass_time <  %(day_end)s
              AND LEFT(area_code, %(prefix_len)s) = ANY(%(areas)s)
              AND direction_index IN (%(in_key)s, %(out_key)s)
              AND COALESCE(vehicle_type, '') <> 'pedestrian'
            GROUP BY 1, 2, 3, 4, 5
        """

        conn = None
        cursor = None
        try:
            conn = self.postgres_conn.get_connection()
            cursor = conn.cursor()
            cursor.execute(sql, {
                "in_key": INBOUND_DIRECTION_KEY,
                "out_key": OUTBOUND_DIRECTION_KEY,
                "areas": area_prefixes,
                "prefix_len": AREA_PREFIX_LEN,
                "day_start": day_start,
                "day_end": day_end,
            })
            columns = [c[0] for c in cursor.description]
            rows = [dict(zip(columns, r)) for r in cursor.fetchall()]
            logger.info("📊 get_class_lane_counts areas=%s day=%s → %s groups",
                        area_prefixes, day, len(rows))
            return rows
        except Exception:
            logger.exception("❌ Error fetching class/lane counts (areas=%s)", area_prefixes)
            return []
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    def get_vehicle_type_pcu(self):
        """คืน {type_name: pcu} จากตาราง vehicle_type (ใช้ override ค่า PCU ใน TYPE_MAP)"""
        sql = "SELECT type_name, pcu FROM vehicle_type"
        conn = None
        cursor = None
        try:
            conn = self.postgres_conn.get_connection()
            cursor = conn.cursor()
            cursor.execute(sql)
            return {name: float(pcu) for name, pcu in cursor.fetchall() if pcu is not None}
        except Exception:
            logger.exception("❌ Error fetching vehicle_type pcu")
            return {}
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # ───────────────────── อ่านจากตาราง records (สรุปทุก 5 นาที) ─────────────────────
    # ไม่ดักจับ exception ในสองเมธอดข้างล่าง ปล่อยให้ generate_daily_pdf จับแล้วแปลงเป็น
    # ReportGenerationError — ไม่งั้น query พังจะได้ PDF ที่เป็น 0 ทั้งฉบับโดยไม่มีใครรู้
    def _query_dicts(self, sql: str, params: dict):
        conn = None
        cursor = None
        try:
            conn = self.postgres_conn.get_connection()
            cursor = conn.cursor()
            cursor.execute(sql, params)
            columns = [c[0] for c in cursor.description]
            return [dict(zip(columns, r)) for r in cursor.fetchall()]
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    def count_record_slots(self, day: date_cls) -> int:
        """จำนวน slot (time_range_id) ที่มีใน records ของวันนั้น (ครบ = SLOTS_PER_DAY)"""
        day_start = datetime.combine(day, datetime.min.time())
        try:
            rows = self._query_dicts(
                "SELECT COUNT(DISTINCT time_range_id) AS n FROM records "
                "WHERE created_date >= %(s)s AND created_date < %(e)s",
                {"s": day_start, "e": day_start + timedelta(days=1)},
            )
            return int(rows[0]["n"]) if rows else 0
        except Exception:
            logger.exception("❌ Error counting records slots (day=%s)", day)
            return 0

    def get_records_hourly_bin_matrix(self, checkpoint_id: int, day: date_cls):
        """เหมือน get_hourly_bin_matrix แต่อ่านจาก records: ชั่วโมง x ช่วง 15 นาที x ทิศ
        slot 5 นาที -> hour = (id-1)/12, bin_index = ((id-1) mod 12)/3 (1 ช่วง 15 นาที = 3 slot)
        direction เก็บยอดรวมทั้งสองทิศต่อประเภทรถ จึง SUM ข้ามประเภทรถ"""
        day_start = datetime.combine(day, datetime.min.time())
        rows = self._query_dicts(
            """
            SELECT
                ((time_range_id - 1) / 12) AS hour,
                (MOD(time_range_id - 1, 12) / 3) AS bin_index,
                COALESCE(SUM((direction ->> %(in_key)s)::int), 0)  AS inbound_vol,
                COALESCE(SUM((direction ->> %(out_key)s)::int), 0) AS outbound_vol
            FROM records
            WHERE checkpoint_id = %(cp)s
              AND created_date >= %(s)s AND created_date < %(e)s
            GROUP BY 1, 2
            ORDER BY 1, 2
            """,
            {
                "cp": checkpoint_id,
                "in_key": INBOUND_DIRECTION_KEY,
                "out_key": OUTBOUND_DIRECTION_KEY,
                "s": day_start,
                "e": day_start + timedelta(days=1),
            },
        )
        logger.info("📊 get_records_hourly_bin_matrix cp=%s day=%s → %s bins", checkpoint_id, day, len(rows))
        return rows

    def get_records_class_lane_counts(self, checkpoint_id: int, day: date_cls):
        """เหมือน get_class_lane_counts (คอลัมน์เดียวกัน: hour, direction_index, crossing_index_code,
        lane_no, vehicle_type, n) แต่อ่านจาก records โดยกระจาย lane_volume {"ทิศ": {"lane_name": n}}
        - lane_no = lane_name ของตาราง lane (ไม่ซ้ำภายในทิศเดียวกัน), crossing_index_code = "" ให้
          build_report_tables เรียงช่องตาม lane_name
        - เอาเฉพาะช่องที่มีรถ (n > 0) เหมือน query เดิม ช่องกล้อง ICD ที่ไม่มีข้อมูลจึงไม่โผล่เป็นคอลัมน์ 0"""
        day_start = datetime.combine(day, datetime.min.time())
        rows = self._query_dicts(
            """
            SELECT
                ((r.time_range_id - 1) / 12) AS hour,
                d.key AS direction_index,
                l.key AS lane_no,
                COALESCE(vt.type_name, 'other') AS vehicle_type,
                SUM(l.value::int) AS n
            FROM records r
            LEFT JOIN vehicle_type vt ON vt.type_id = r.car_type_id
            CROSS JOIN LATERAL jsonb_each(r.lane_volume) AS d(key, value)
            CROSS JOIN LATERAL jsonb_each_text(
                CASE WHEN jsonb_typeof(d.value) = 'object' THEN d.value ELSE '{}'::jsonb END
            ) AS l(key, value)
            WHERE r.checkpoint_id = %(cp)s
              AND r.created_date >= %(s)s AND r.created_date < %(e)s
              AND d.key IN (%(in_key)s, %(out_key)s)
            GROUP BY 1, 2, 3, 4
            HAVING SUM(l.value::int) > 0
            """,
            {
                "cp": checkpoint_id,
                "in_key": INBOUND_DIRECTION_KEY,
                "out_key": OUTBOUND_DIRECTION_KEY,
                "s": day_start,
                "e": day_start + timedelta(days=1),
            },
        )
        for r in rows:
            r["crossing_index_code"] = ""
        logger.info("📊 get_records_class_lane_counts cp=%s day=%s → %s groups", checkpoint_id, day, len(rows))
        return rows

    def get_records_hourly_by_type(self, checkpoint_id: int, day: date_cls):
        """ใหม่: สำหรับหน้า dashboard — ชั่วโมง x ประเภทรถ (ชื่อดิบจากตาราง vehicle_type) x ทิศ จาก records
        คืน [{hour, vehicle_type, in_n, out_n}]"""
        day_start = datetime.combine(day, datetime.min.time())
        rows = self._query_dicts(
            """
            SELECT
                ((r.time_range_id - 1) / 12) AS hour,
                COALESCE(vt.type_name, 'other') AS vehicle_type,
                COALESCE(SUM((r.direction ->> %(in_key)s)::int), 0)  AS in_n,
                COALESCE(SUM((r.direction ->> %(out_key)s)::int), 0) AS out_n
            FROM records r
            LEFT JOIN vehicle_type vt ON vt.type_id = r.car_type_id
            WHERE r.checkpoint_id = %(cp)s
              AND r.created_date >= %(s)s AND r.created_date < %(e)s
            GROUP BY 1, 2
            """,
            {
                "cp": checkpoint_id,
                "in_key": INBOUND_DIRECTION_KEY,
                "out_key": OUTBOUND_DIRECTION_KEY,
                "s": day_start,
                "e": day_start + timedelta(days=1),
            },
        )
        logger.info("📊 get_records_hourly_by_type cp=%s day=%s → %s groups", checkpoint_id, day, len(rows))
        return rows