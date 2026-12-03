import tempfile
import unittest
from pathlib import Path

from models.booking import BookingCreateRequest
from services.booking_service import (
    BookingService,
    BookingValidationError,
    DuplicateBookingError,
)


class BookingServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.bookings_file = Path(self.temp_dir.name) / "bookings.json"
        self.service = BookingService(file_path=self.bookings_file)

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def test_requires_explicit_confirmation(self) -> None:
        with self.assertRaises(ValueError):
            BookingCreateRequest(
                pickup_location="New Bus Stand",
                destination_location="Mariamman Koil",
                customer_name="Karthik",
                confirmed=False,
            )

    def test_rejects_placeholder_locations(self) -> None:
        with self.assertRaises(ValueError):
            BookingCreateRequest(
                pickup_location="unknown",
                destination_location="Mariamman Koil",
                customer_name="Karthik",
                confirmed=True,
            )

    def test_rejects_same_pickup_and_destination(self) -> None:
        req = BookingCreateRequest(
            pickup_location="New Bus Stand",
            destination_location="new bus stand",
            customer_name="Karthik",
            confirmed=True,
        )
        with self.assertRaises(BookingValidationError):
            self.service.create_booking(req)

    def test_creates_unique_booking_and_prevents_duplicates(self) -> None:
        req = BookingCreateRequest(
            pickup_location="New Bus Stand",
            destination_location="Mariamman Koil",
            customer_name="Karthik",
            confirmed=True,
            session_id="sess_123",
            language_hint="Tanglish",
        )
        created = self.service.create_booking(req)
        self.assertTrue(created.booking_id.startswith("TX-"))
        self.assertEqual(created.status, "confirmed")

        saved = self.service.list_bookings()
        self.assertEqual(len(saved), 1)
        self.assertEqual(saved[0].booking_id, created.booking_id)

        with self.assertRaises(DuplicateBookingError):
            self.service.create_booking(req)


if __name__ == "__main__":
    unittest.main()
