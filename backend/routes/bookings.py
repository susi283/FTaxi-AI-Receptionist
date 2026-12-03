from fastapi import APIRouter, HTTPException, status

from models.booking import BookingCreateRequest, BookingListResponse, BookingRecord
from services.booking_service import (
    BookingValidationError,
    DuplicateBookingError,
    booking_service,
)

router = APIRouter(prefix="/api/bookings", tags=["bookings"])


@router.get("", response_model=BookingListResponse)
async def get_bookings() -> BookingListResponse:
    bookings = booking_service.list_bookings()
    return BookingListResponse(bookings=bookings, total=len(bookings))


@router.post("", response_model=BookingRecord, status_code=status.HTTP_201_CREATED)
async def create_booking(payload: BookingCreateRequest) -> BookingRecord:
    try:
        return booking_service.create_booking(payload)
    except DuplicateBookingError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": str(exc),
                "existing_booking": exc.existing_booking.model_dump(),
            },
        ) from exc
    except BookingValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
