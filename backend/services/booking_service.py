import json
import os
import secrets
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from config import settings
from models.booking import BookingCreateRequest, BookingRecord


class DuplicateBookingError(Exception):
    def __init__(self, message: str, existing_booking: BookingRecord):
        super().__init__(message)
        self.existing_booking = existing_booking


class BookingValidationError(Exception):
    pass


class BookingService:
    def __init__(self, file_path: Optional[Path] = None):
        self.file_path = file_path or settings.BOOKINGS_FILE
        self._lock = threading.Lock()
        self._ensure_storage()

    def _ensure_storage(self) -> None:
        self.file_path.parent.mkdir(parents=True, exist_ok=True)
        if not self.file_path.exists():
            self._write_raw([])

    def _read_raw(self) -> list[dict]:
        self._ensure_storage()
        try:
            content = self.file_path.read_text(encoding="utf-8").strip()
            if not content:
                return []
            data = json.loads(content)
            return data if isinstance(data, list) else []
        except (json.JSONDecodeError, OSError):
            return []

    def _write_raw(self, records: list[dict]) -> None:
        self.file_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = self.file_path.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(records, indent=2, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp_path, self.file_path)

    def _generate_booking_id(self, existing_ids: set[str]) -> str:
        date_part = datetime.now(timezone.utc).strftime("%Y%m%d")
        for _ in range(10):
            suffix = secrets.token_hex(2).upper()
            candidate = f"TX-{date_part}-{suffix}"
            if candidate not in existing_ids:
                return candidate
        return f"TX-{date_part}-{secrets.token_hex(4).upper()}"

    def list_bookings(self) -> list[BookingRecord]:
        with self._lock:
            raw_items = self._read_raw()
        records: list[BookingRecord] = []
        for item in raw_items:
            try:
                records.append(BookingRecord(**item))
            except Exception:
                continue
        records.sort(key=lambda r: r.created_at, reverse=True)
        return records

    def create_booking(self, payload: BookingCreateRequest) -> BookingRecord:
        if not payload.confirmed:
            raise BookingValidationError(
                "Booking cannot be created without explicit customer confirmation."
            )

        if payload.pickup_location.lower() == payload.destination_location.lower():
            raise BookingValidationError(
                "Pickup location and destination location cannot be identical."
            )

        with self._lock:
            raw_items = self._read_raw()
            existing_records = [BookingRecord(**item) for item in raw_items]
            now = datetime.now(timezone.utc)

            for record in existing_records:
                if payload.session_id and record.session_id == payload.session_id:
                    raise DuplicateBookingError(
                        f"A booking ({record.booking_id}) already exists for this conversation.",
                        record,
                    )

                same_details = (
                    record.pickup_location.lower() == payload.pickup_location.lower()
                    and record.destination_location.lower()
                    == payload.destination_location.lower()
                    and record.customer_name.lower() == payload.customer_name.lower()
                )
                if same_details:
                    try:
                        created_dt = datetime.fromisoformat(record.created_at)
                        if (now - created_dt).total_seconds() < 300:
                            raise DuplicateBookingError(
                                f"Duplicate booking prevented. Existing booking ID: {record.booking_id}.",
                                record,
                            )
                    except ValueError:
                        pass

            existing_ids = {r.booking_id for r in existing_records}
            new_record = BookingRecord(
                booking_id=self._generate_booking_id(existing_ids),
                pickup_location=payload.pickup_location,
                destination_location=payload.destination_location,
                customer_name=payload.customer_name,
                status="confirmed",
                created_at=now.isoformat(),
                session_id=payload.session_id,
                language_hint=payload.language_hint,
            )

            raw_items.append(new_record.model_dump())
            self._write_raw(raw_items)
            return new_record


booking_service = BookingService()
