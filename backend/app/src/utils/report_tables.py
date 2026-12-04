# backend/app/src/utils/report_tables.py
"""สร้างข้อมูลตารางหน้า 2 (แยกประเภทรถ) และหน้า 3-4 (แยกช่องจราจรรายชั่วโมง)"""
from collections import defaultdict

IN, OUT = "IN", "OUT"

VEHICLE_ROWS = ["รถยนต์ส่วนบุคคล", "รถจักรยานยนต์", "รถโดยสาร", "รถบรรทุก",
                "รถบรรทุกขนาดเล็ก", "รถตู้", "รถสามล้อเครื่อง", "รถ SUV", "อื่นๆ"]

# vehicle_pass.vehicle_type -> (แถวในรายงาน, PCU สำรอง)   *** แก้ที่นี่ที่เดียว ***
# ถ้าส่ง pcu_override (จากตาราง vehicle_type) มา จะใช้ค่านั้นก่อน
TYPE_MAP = {
    "vehicle":           ("รถยนต์ส่วนบุคคล",  1.0),
    "twoWheelVehicle":   ("รถจักรยานยนต์",    0.5),
    "motorVehicle":      ("รถจักรยานยนต์",    1.0),   # PCU ตามตาราง vehicle_type
    "largeBus":          ("รถโดยสาร",         2.0),
    "truck":             ("รถบรรทุก",         2.5),
    "pickupTruck":       ("รถบรรทุกขนาดเล็ก", 1.5),   # สมมติ: ไม่มีในตาราง vehicle_type ยืนยันด้วย
    "buggy":             ("รถบรรทุกขนาดเล็ก", 1.5),
    "van":               ("รถตู้",            1.5),
    "threeWheelVehicle": ("รถสามล้อเครื่อง",  1.0),   # = tukTuk ในตาราง
    "tukTuk":            ("รถสามล้อเครื่อง",  1.0),
    "SUVMPV":            ("รถ SUV",           1.0),
    "other":             ("อื่นๆ",            1.0),
}
DEFAULT_TYPE = ("อื่นๆ", 1.0)

MAX_LANE_COLS = 20     # คอลัมน์ช่องจราจรสูงสุดต่อบล็อก (รูปต้นแบบ = 5 ชม. x 4 ช่อง)
BLOCKS_PER_PAGE = 3
# หัวตาราง "06:00" = ข้อมูลช่วง 05:00-05:59 (HEAD_OFFSET=1, หัวไล่ 01:00-24:00)
# ตั้งเป็น 0 ถ้าต้องการให้ "06:00" = ช่วง 06:00-06:59 (หัวไล่ 00:00-23:00)
HEAD_OFFSET = 1


def _to_int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return 0


def build_report_tables(rows, inbound_key, outbound_key, pcu_override=None):
    pcu_override = pcu_override or {}

    cls = {d: {t: [0] * 24 for t in VEHICLE_ROWS} for d in (IN, OUT)}
    row_pcu = {d: defaultdict(float) for d in (IN, OUT)}
    pcu_h = {d: [0.0] * 24 for d in (IN, OUT)}

    lane_cnt = defaultdict(int)      # (dir, lane_key, hour, label) -> n
    lane_pcu = defaultdict(float)    # (dir, lane_key, hour)
    lane_tot = defaultdict(int)      # (dir, lane_key, hour)
    lanes = {IN: set(), OUT: set()}

    for r in rows:
        d = IN if r["direction_index"] == inbound_key else OUT
        vtype = r["vehicle_type"]
        label, w = TYPE_MAP.get(vtype, DEFAULT_TYPE)
        w = pcu_override.get(vtype, w)
        h, n = _to_int(r["hour"]), _to_int(r["n"])
        if not 0 <= h < 24:
            continue
        lane_key = (r["crossing_index_code"] or "", _to_int(r["lane_no"]))
        lanes[d].add(lane_key)

        cls[d][label][h] += n
        row_pcu[d][label] += n * w
        pcu_h[d][h] += n * w

        lane_cnt[(d, lane_key, h, label)] += n
        lane_pcu[(d, lane_key, h)] += n * w
        lane_tot[(d, lane_key, h)] += n

    # ---------- หน้า 2 ----------
    def class_rows(d):
        out = [[t, cls[d][t], sum(cls[d][t]), round(row_pcu[d][t])] for t in VEHICLE_ROWS]
        tot = [sum(cls[d][t][h] for t in VEHICLE_ROWS) for h in range(24)]
        out.append(["pcu", [round(v) for v in pcu_h[d]], round(sum(pcu_h[d])), ""])
        out.append(["total", tot, sum(tot), ""])
        return out

    # ยอดรวม IN+OUT ต่อประเภท (ใช้ทำกราฟ Bar/Pie)
    class_totals = {t: sum(cls[IN][t]) + sum(cls[OUT][t]) for t in VEHICLE_ROWS}

    # ---------- หน้า 3-4: คอลัมน์ช่องจราจรตามที่มีจริง (อย่างน้อยทิศละ 2) ----------
    def lane_keys(d):
        keys = sorted(lanes[d])
        while len(keys) < 2:
            keys.append(("~", len(keys)))   # ช่องว่าง แสดง 0
        return keys

    in_keys, out_keys = lane_keys(IN), lane_keys(OUT)
    cols = [(IN, k) for k in in_keys] + [(OUT, k) for k in out_keys]
    lane_labels = [f"L{i + 1}" for i in range(len(cols))]
    per_block = max(1, MAX_LANE_COLS // len(cols))

    blocks = []
    for start in range(0, 24, per_block):
        hours = list(range(start, min(start + per_block, 24)))       # ชั่วโมงจริง 0..23
        body = []
        for t in VEHICLE_ROWS:
            body.append((t, [lane_cnt.get((d, k, h, t), 0)
                             for h in hours for d, k in cols]))
        body.append(("PCU", [round(lane_pcu.get((d, k, h), 0))
                             for h in hours for d, k in cols]))
        body.append(("Total", [lane_tot.get((d, k, h), 0)
                              for h in hours for d, k in cols]))
        blocks.append({
            "hours": [f"{h + HEAD_OFFSET:02d}:00" for h in hours],
            "rows": body,
        })

    lane_pages = [blocks[i:i + BLOCKS_PER_PAGE] for i in range(0, len(blocks), BLOCKS_PER_PAGE)]

    return {
        "class_in": class_rows(IN),
        "class_out": class_rows(OUT),
        "class_totals": class_totals,
        "lane_cols": lane_labels,
        "n_in": len(in_keys),
        "n_out": len(out_keys),
        "lane_pages": lane_pages,
    }