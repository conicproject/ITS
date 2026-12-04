# backend/app/src/schemas/greenlist.py
from pydantic import BaseModel
from typing import Optional
from datetime import datetime, date

class GreenlistCreate(BaseModel):
    department_id:   Optional[int] = None
    license_plate:   str
    plate_province:  Optional[str] = None
    color:           Optional[str] = None
    type:            Optional[str] = None
    special_type_id: Optional[int] = None
    note:            Optional[str] = ""

class GreenlistResponse(BaseModel):
    id:      int
    message: str

class CheckGreenlistRequest(BaseModel):
    minutes: int = 5