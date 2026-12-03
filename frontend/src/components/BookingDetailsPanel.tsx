import {
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  User,
} from 'lucide-react';
import type {
  BookingFieldKey,
  BookingRecord,
  BookingState,
} from '../types/booking';

interface BookingDetailsPanelProps {
  bookingState: BookingState;
  confirmedBooking: BookingRecord | null;
  savedBookings: BookingRecord[];
  isLoadingBookings: boolean;
  isSavingBooking: boolean;
  onRefreshBookings: () => void;
}

const FIELD_LABELS: Record<BookingFieldKey, string> = {
  pickup_location: 'Pickup location',
  destination_location: 'Destination location',
  customer_name: 'Customer name',
};

function getBookingStatusDisplay(
  state: BookingState,
  isSaving: boolean,
): { label: string; toneClass: string } {
  if (isSaving) {
    return { label: 'Saving booking...', toneClass: 'text-blue-700' };
  }
  if (state.booking_confirmed) {
    return { label: 'Confirmed & saved', toneClass: 'text-emerald-700' };
  }
  if (state.booking_ready && state.requires_confirmation) {
    return {
      label: 'Awaiting explicit customer confirmation',
      toneClass: 'text-amber-700',
    };
  }
  if (
    state.pickup_location ||
    state.destination_location ||
    state.customer_name
  ) {
    return { label: 'Collecting details', toneClass: 'text-blue-700' };
  }
  return { label: 'Waiting for customer', toneClass: 'text-slate-500' };
}

export function BookingDetailsPanel({
  bookingState,
  confirmedBooking,
  savedBookings,
  isLoadingBookings,
  isSavingBooking,
  onRefreshBookings,
}: BookingDetailsPanelProps) {
  const statusInfo = getBookingStatusDisplay(bookingState, isSavingBooking);

  return (
    <div className="flex flex-col gap-6">
      {/* Live Booking State Panel */}
      <section
        id="booking-details"
        aria-labelledby="booking-details-heading"
        className="rounded-xl border border-slate-200 bg-white p-6"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2
              id="booking-details-heading"
              className="text-base font-semibold text-slate-900"
            >
              Booking Details
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Verified fields captured during this call
            </p>
          </div>
          {isSavingBooking && (
            <Loader2
              className="h-4 w-4 animate-spin text-blue-700"
              aria-label="Saving booking"
            />
          )}
        </div>

        {/* Confirmed Ticket Highlight */}
        {confirmedBooking && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex items-center gap-2 text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold">Booking Confirmed</span>
            </div>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs text-emerald-800">Booking ID</span>
              <span className="font-mono text-sm font-semibold text-emerald-950 tabular-nums">
                {confirmedBooking.booking_id}
              </span>
            </div>
          </div>
        )}

        {/* Structured Key-Value Rows */}
        <dl className="mt-4 divide-y divide-slate-100">
          <div className="flex items-start justify-between gap-4 py-3">
            <dt className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Pickup Location</span>
            </dt>
            <dd className="text-right text-sm font-medium text-slate-900">
              {bookingState.pickup_location || (
                <span className="font-normal text-slate-400">Not provided</span>
              )}
            </dd>
          </div>

          <div className="flex items-start justify-between gap-4 py-3">
            <dt className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Navigation
                className="h-3.5 w-3.5 text-slate-400"
                aria-hidden="true"
              />
              <span>Destination Location</span>
            </dt>
            <dd className="text-right text-sm font-medium text-slate-900">
              {bookingState.destination_location || (
                <span className="font-normal text-slate-400">Not provided</span>
              )}
            </dd>
          </div>

          <div className="flex items-start justify-between gap-4 py-3">
            <dt className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <User className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Customer Name</span>
            </dt>
            <dd className="text-right text-sm font-medium text-slate-900">
              {bookingState.customer_name || (
                <span className="font-normal text-slate-400">Not provided</span>
              )}
            </dd>
          </div>

          <div className="flex items-start justify-between gap-4 py-3">
            <dt className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Booking Status</span>
            </dt>
            <dd className={`text-right text-xs font-semibold ${statusInfo.toneClass}`}>
              {statusInfo.label}
            </dd>
          </div>

          <div className="flex items-start justify-between gap-4 py-3">
            <dt className="text-xs font-medium text-slate-500">Booking ID</dt>
            <dd className="text-right font-mono text-xs font-medium text-slate-800 tabular-nums">
              {confirmedBooking ? confirmedBooking.booking_id : 'Pending confirmation'}
            </dd>
          </div>
        </dl>

        {bookingState.missing_fields.length > 0 && (
          <div className="mt-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
            Missing:{' '}
            {bookingState.missing_fields
              .map((field) => FIELD_LABELS[field])
              .join(' · ')}
          </div>
        )}
      </section>

      {/* Saved Bookings Ledger (JSON File Persistence) */}
      <section
        id="saved-bookings"
        aria-labelledby="saved-bookings-heading"
        className="rounded-xl border border-slate-200 bg-white p-6"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2
              id="saved-bookings-heading"
              className="text-base font-semibold text-slate-900"
            >
              Saved Bookings
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Confirmed trips stored · {savedBookings.length} total
            </p>
          </div>

          <button
            type="button"
            onClick={onRefreshBookings}
            disabled={isLoadingBookings}
            aria-label="Refresh saved bookings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoadingBookings ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
        </div>

        <div className="mt-4 max-h-[260px] overflow-y-auto">
          {isLoadingBookings && savedBookings.length === 0 ? (
            <div className="space-y-3" aria-label="Loading saved bookings">
              <div className="h-12 rounded-lg bg-slate-100 animate-pulse" />
              <div className="h-12 rounded-lg bg-slate-100 animate-pulse" />
            </div>
          ) : savedBookings.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No confirmed bookings saved yet. Completed voice bookings will
              appear here automatically.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {savedBookings.map((booking) => (
                <li key={booking.booking_id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {booking.booking_id}
                    </span>
                    <span className="text-xs font-medium text-emerald-700">
                      Confirmed
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-slate-800">
                    {booking.pickup_location} &rarr;{' '}
                    {booking.destination_location}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    {booking.customer_name} ·{' '}
                    {new Date(booking.created_at).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
