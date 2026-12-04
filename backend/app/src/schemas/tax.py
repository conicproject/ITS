# backend/app/src/schemas/tax.py
from pydantic import BaseModel
from typing import Optional
from datetime import datetime, date

class TaxCreate(BaseModel):
    department_id:   Optional[int] = None
    license_plate:   str
    plate_province:  Optional[str] = None
    color:           Optional[str] = None
    type:            Optional[str] = None
    special_type_id: Optional[int] = None
    note:            Optional[str] = ""

class TaxResponse(BaseModel):
    id:      int
    message: str

class CheckTaxRequest(BaseModel):
    minutes: int = 5