import type {
  BookingCreatePayload,
  BookingRecord,
  RealtimeSessionCredentials,
} from '../types/booking';

export class ApiRequestError extends Error {
  status: number;
  code?: string;
  existingBooking?: BookingRecord;

  constructor(
    message: string,
    status: number,
    code?: string,
    existingBooking?: BookingRecord,
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.existingBooking = existingBooking;
  }
}

function parseErrorResponse(data: unknown, fallbackMessage: string): {
  message: string;
  code?: string;
  existingBooking?: BookingRecord;
} {
  if (!data || typeof data !== 'object') {
    return { message: fallbackMessage };
  }
  const obj = data as Record<string, unknown>;
  const detail = obj.detail;
  if (typeof detail === 'string') {
    return { message: detail };
  }
  if (detail && typeof detail === 'object') {
    const detailObj = detail as Record<string, unknown>;
    return {
      message:
        typeof detailObj.message === 'string'
          ? detailObj.message
          : fallbackMessage,
      code: typeof detailObj.code === 'string' ? detailObj.code : undefined,
      existingBooking: detailObj.existing_booking as BookingRecord | undefined,
    };
  }
  if (typeof obj.error === 'string') {
    return { message: obj.error };
  }
  return { message: fallbackMessage };
}

export async function createRealtimeSession(
  voice?: string,
): Promise<RealtimeSessionCredentials> {
  const response = await fetch('/api/realtime/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(voice ? { voice } : {}),
  });

  if (!response.ok) {
    let parsed: unknown = null;
    try {
      parsed = await response.json();
    } catch {
      // ignore parse failure
    }
    const info = parseErrorResponse(
      parsed,
      `Failed to create voice session (HTTP ${response.status}).`,
    );
    throw new ApiRequestError(info.message, response.status, info.code);
  }

  return (await response.json()) as RealtimeSessionCredentials;
}

export async function fetchBookings(): Promise<BookingRecord[]> {
  const response = await fetch('/api/bookings');
  if (!response.ok) {
    throw new ApiRequestError(
      `Failed to load bookings (HTTP ${response.status}).`,
      response.status,
    );
  }
  const data = (await response.json()) as { bookings?: BookingRecord[] };
  return Array.isArray(data.bookings) ? data.bookings : [];
}

export async function createBooking(
  payload: BookingCreatePayload,
): Promise<BookingRecord> {
  const response = await fetch('/api/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let parsed: unknown = null;
    try {
      parsed = await response.json();
    } catch {
      // ignore parse failure
    }
    const info = parseErrorResponse(
      parsed,
      `Failed to save booking (HTTP ${response.status}).`,
    );
    throw new ApiRequestError(
      info.message,
      response.status,
      info.code,
      info.existingBooking,
    );
  }

  return (await response.json()) as BookingRecord;
}
