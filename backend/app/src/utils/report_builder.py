# backend/app/src/utils/report_builder.py

import base64
import io
from datetime import datetime, date as date_cls
from typing import Dict, List

import matplotlib
matplotlib.use("Agg")  # ไม่ต้องใช้ GUI backend (รันบน server ได้)
import matplotlib.pyplot as plt

from jinja2 import Environment, FileSystemLoader, select_autoescape
from weasyprint import HTML

ROW_LABELS = ["00-15", "15-30", "30-45", "45-00"]
THAI_MONTHS_ABBR = [
    "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
    "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
]


def empty_matrix() -> Dict[str, List[int]]:
    """สร้าง matrix เปล่า (0 ทั้งหมด) 4 แถว x 24 ชั่วโมง"""
    return {row: [0] * 24 for row in ROW_LABELS}


def format_thai_date(d: date_cls) -> str:
    """แปลง date เป็นรูปแบบไทย เช่น 31 สิงหาคม 2569"""
    thai_months_full = [
        "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
        "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
    ]
    return f"{d.day} {thai_months_full[d.month - 1]} {d.year + 543}"


def row_total(matrix: Dict[str, List[int]], row: str) -> int:
    return sum(matrix[row])


def col_total(matrix: Dict[str, List[int]], hour_index: int) -> int:
    return sum(matrix[row][hour_index] for row in ROW_LABELS)


def grand_total(matrix: Dict[str, List[int]]) -> int:
    return sum(row_total(matrix, row) for row in ROW_LABELS)


def hourly_totals(matrix: Dict[str, List[int]]) -> List[int]:
    """รวมทั้ง 4 ช่วง 15 นาที ต่อ 1 ชั่วโมง -> ได้ list ยาว 24"""
    return [col_total(matrix, h) for h in range(24)]


def build_table_html(matrix: Dict[str, List[int]]) -> str:
    """สร้างตาราง HTML รูปแบบเดียวกับในภาพตัวอย่าง (TIME x ชั่วโมง + All + total)"""
    hour_headers = [f"{h:02d}-{(h + 1) % 24:02d}" for h in range(24)]

    thead = "<tr><th class='time-col'>TIME</th>" + "".join(
        f"<th>{h}</th>" for h in hour_headers
    ) + "<th>All</th></tr>"

    rows_html = ""
    for row in ROW_LABELS:
        cells = "".join(f"<td>{matrix[row][h]}</td>" for h in range(24))
        rows_html += (
            f"<tr><td class='time-col'>{row}</td>{cells}"
            f"<td class='all-col'>{row_total(matrix, row)}</td></tr>"
        )

    total_cells = "".join(f"<td>{col_total(matrix, h)}</td>" for h in range(24))
    rows_html += (
        f"<tr class='total-row'><td class='time-col'>total</td>{total_cells}"
        f"<td class='all-col'>{grand_total(matrix)}</td></tr>"
    )

    return f"<table class='data-table'><thead>{thead}</thead><tbody>{rows_html}</tbody></table>"


def _fig_to_base64(fig) -> str:
    buf = io.BytesIO()
    fig.savefig(buf, format="png")
    plt.close(fig)
    buf.seek(0)
    return base64.b64encode(buf.read()).decode("ascii")


def _setup_thai_font():
    # ใช้ฟอนต์ไทยเดียวกับ PDF ถ้าไม่มีจะ fallback เป็น DejaVu Sans (ตัวอักษรไทยจะเป็นกล่อง)
    plt.rcParams["font.family"] = ["Waree", "Tlwg Typist", "DejaVu Sans"]


def build_chart_base64(inbound_matrix: Dict[str, List[int]], outbound_matrix: Dict[str, List[int]]) -> str:
    """วาดกราฟเส้นเปรียบเทียบ inbound/outbound รายชั่วโมง -> คืนเป็น base64 PNG"""
    inbound_hourly = hourly_totals(inbound_matrix)
    outbound_hourly = hourly_totals(outbound_matrix)
    x_labels = [f"{(h + 1) % 24 if h == 23 else h + 1:02d}:00" for h in range(24)]
    x_labels[-1] = "24:00"

    fig, ax = plt.subplots(figsize=(9.5, 3.4), dpi=150)
    ax.plot(x_labels, inbound_hourly, marker="o", markersize=3, linewidth=1.3,
            color="#1f6fd6", label="inbound")
    ax.plot(x_labels, outbound_hourly, marker="o", markersize=3, linewidth=1.3,
            color="#f5891f", label="outbound")

    ax.set_title("Graph of Traffic Volume (Inbound/Outbound)", fontsize=10, loc="left")
    ax.set_xlabel("Time", fontsize=8)
    ax.set_ylabel("Traffic Volume", fontsize=8)
    ax.tick_params(axis="x", rotation=0, labelsize=6.5)
    ax.tick_params(axis="y", labelsize=7)
    ax.legend(fontsize=7, loc="upper right")
    ax.grid(True, linewidth=0.3, alpha=0.6)
    fig.tight_layout()

    return _fig_to_base64(fig)


def build_bar_chart_base64(class_totals: Dict[str, int]) -> str:
    """Volume&Classification Bar Graph: ยอดรวม IN+OUT ต่อประเภทรถ (คืน "" ถ้าไม่มีข้อมูล)"""
    if not class_totals or sum(class_totals.values()) == 0:
        return ""
    _setup_thai_font()
    labels = list(class_totals.keys())
    values = list(class_totals.values())
    colors = plt.cm.tab10.colors

    fig, ax = plt.subplots(figsize=(6.4, 3.4), dpi=150)
    ax.bar(labels, values, color=[colors[i % 10] for i in range(len(labels))])
    ax.set_title("Volume&Classification Bar Graph", fontsize=10, loc="left")
    ax.set_xlabel("TYPE", fontsize=7)
    ax.set_ylabel("All", fontsize=7)
    ax.tick_params(axis="x", labelsize=5.5)
    ax.tick_params(axis="y", labelsize=6.5)
    ax.grid(True, axis="y", linewidth=0.3, alpha=0.6)
    ax.set_axisbelow(True)
    fig.tight_layout()
    return _fig_to_base64(fig)


def build_pie_chart_base64(class_totals: Dict[str, int]) -> str:
    """Volume&Classification Pie Graph (คืน "" ถ้าไม่มีข้อมูล)"""
    items = [(k, v) for k, v in (class_totals or {}).items() if v > 0]
    if not items:
        return ""
    _setup_thai_font()
    labels, values = zip(*items)
    colors = plt.cm.tab10.colors

    fig, ax = plt.subplots(figsize=(4.4, 3.4), dpi=150)
    ax.pie(values, labels=labels, startangle=90, counterclock=False,
           colors=[colors[i % 10] for i in range(len(values))],
           textprops={"fontsize": 5.5})
    ax.set_title("Volume&Classification Pie Graph", fontsize=9)
    fig.tight_layout()
    return _fig_to_base64(fig)


def _b64_file(path: str) -> str:
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")


def render_report_pdf(
    template_dir: str,
    output_path: str,
    report_date: date_cls,
    checkpoints: List[Dict],
    org_line1: str = "กองระบบเทคโนโลยีจราจร",
    org_line2: str = "สำนักการจราจรและขนส่ง",
    org_line3: str = "กรุงเทพมหานคร",
    logo_left_path: str = None,
    logo_right_path: str = None,
) -> str:
    """
    ประกอบ HTML จาก template + ข้อมูล แล้ว render เป็น PDF จริง
    รองรับหลาย checkpoint ในไฟล์เดียว — แต่ละจุดแยกหน้า

    checkpoints: list ของ dict แต่ละอันต้องมี key:
        checkpoint_name, road_name, inbound_matrix, outbound_matrix
    และ (จาก build_report_tables) class_in, class_out, class_totals,
        lane_cols, n_in, n_out, lane_pages
    """
    env = Environment(
        loader=FileSystemLoader(template_dir),
        autoescape=select_autoescape(["html"]),
    )
    template = env.get_template("vehicle_report_template.html")

    checkpoint_views = []
    for cp in checkpoints:
        view = {
            "checkpoint_name": cp["checkpoint_name"],
            "road_name": cp["road_name"],
            "inbound_table": build_table_html(cp["inbound_matrix"]),
            "outbound_table": build_table_html(cp["outbound_matrix"]),
            "chart_base64": build_chart_base64(cp["inbound_matrix"], cp["outbound_matrix"]),
        }

        # ข้อมูลหน้า 2-4 ที่ service สร้างจาก build_report_tables
        for key in ("class_in", "class_out", "lane_cols", "n_in", "n_out", "lane_pages"):
            if key in cp:
                view[key] = cp[key]

        totals = cp.get("class_totals") or {}
        view["bar_chart_base64"] = build_bar_chart_base64(totals)
        view["pie_chart_base64"] = build_pie_chart_base64(totals)

        checkpoint_views.append(view)

    html_str = template.render(
        org_line1=org_line1,
        org_line2=org_line2,
        org_line3=org_line3,
        report_date_th=format_thai_date(report_date),
        checkpoints=checkpoint_views,
        logo_left_base64=_b64_file(logo_left_path) if logo_left_path else None,
        logo_right_base64=_b64_file(logo_right_path) if logo_right_path else None,
    )

    HTML(string=html_str, base_url=template_dir).write_pdf(output_path)
    return output_path