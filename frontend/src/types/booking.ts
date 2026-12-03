export type VoiceSessionStatus =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'customer_speaking'
  | 'ai_speaking'
  | 'muted'
  | 'error';

export type BookingFieldKey =
  | 'pickup_location'
  | 'destination_location'
  | 'customer_name';

export interface BookingState {
  pickup_location: string | null;
  destination_location: string | null;
  customer_name: string | null;
  missing_fields: BookingFieldKey[];
  booking_ready: boolean;
  requires_confirmation: boolean;
  booking_confirmed: boolean;
}

export interface BookingRecord {
  booking_id: string;
  pickup_location: string;
  destination_location: string;
  customer_name: string;
  status: 'confirmed';
  created_at: string;
  session_id?: string | null;
  language_hint?: string | null;
}

export interface BookingCreatePayload {
  pickup_location: string;
  destination_location: string;
  customer_name: string;
  confirmed: boolean;
  session_id?: string | null;
  language_hint?: string | null;
}

export interface RealtimeSessionCredentials {
  provider: string;
  model: string;
  voice: string;
  websocket_path: string;
}

export interface TranscriptMessage {
  id: string;
  role: 'customer' | 'assistant';
  text: string;
  timestamp: string;
  isStreaming?: boolean;
  interrupted?: boolean;
}
