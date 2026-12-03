from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator


class BookingState(BaseModel):
    pickup_location: Optional[str] = None
    destination_location: Optional[str] = None
    customer_name: Optional[str] = None
    missing_fields: list[str] = Field(
        default_factory=lambda: [
            "pickup_location",
            "destination_location",
            "customer_name",
        ]
    )
    booking_ready: bool = False
    requires_confirmation: bool = False
    booking_confirmed: bool = False


class BookingCreateRequest(BaseModel):
    pickup_location: str = Field(..., min_length=2, max_length=200)
    destination_location: str = Field(..., min_length=2, max_length=200)
    customer_name: str = Field(..., min_length=2, max_length=120)
    confirmed: bool = Field(
        ...,
        description="Must be True only after explicit customer confirmation.",
    )
    session_id: Optional[str] = Field(default=None, max_length=128)
    language_hint: Optional[str] = Field(default=None, max_length=40)

    @field_validator("pickup_location", "destination_location", "customer_name")
    @classmethod
    def clean_non_empty(cls, value: str) -> str:
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Field must contain at least 2 non-whitespace characters.")
        placeholders = {"unknown", "null", "none", "n/a", "tbd", "test location"}
        if cleaned.lower() in placeholders:
            raise ValueError("Placeholder values are not allowed for booking details.")
        return cleaned

    @field_validator("confirmed")
    @classmethod
    def must_be_confirmed(cls, value: bool) -> bool:
        if not value:
            raise ValueError(
                "Booking cannot be created without explicit customer confirmation."
            )
        return value


class BookingRecord(BaseModel):
    booking_id: str
    pickup_location: str
    destination_location: str
    customer_name: str
    status: Literal["confirmed"] = "confirmed"
    created_at: str
    session_id: Optional[str] = None
    language_hint: Optional[str] = None


class BookingListResponse(BaseModel):
    bookings: list[BookingRecord]
    total: int


class RealtimeSessionRequest(BaseModel):
    voice: Optional[str] = Field(default=None, max_length=40)


class RealtimeSessionResponse(BaseModel):
    client_secret: str
    expires_at: Optional[int] = None
    model: str
    voice: str
    session_id: Optional[str] = None
