# backend/app/config/cors.py
from fastapi.middleware.cors import CORSMiddleware

# เพิ่ม http://conic.ddns.net:5410 — browser เข้าหน้าเว็บผ่านชื่อโดเมนนี้จริง ๆ
# (10.142.1.121:5410 เป็นคนละ origin กันแม้จะชี้ไปเซิร์ฟเวอร์เดียวกัน เพราะ CORS
# เทียบ origin string ตรงตัว ไม่ resolve DNS/IP ให้)
origins = [
    "http://10.142.1.121:5410",
    "http://conic.ddns.net:5410",
]


def setup_cors(app):
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-New-Token"]
    )