import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import util from 'node:util';
import { GoogleGenAI, Modality, Type } from '@google/genai';
import type { FunctionDeclaration, LiveServerMessage } from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env if present as well
dotenv.config({ path: path.resolve(__dirname, 'backend', '.env') });

const PORT = Number(process.env.PORT_APP || 3000);
const BOOKINGS_FILE = path.resolve(__dirname, 'backend', 'data', 'bookings.json');

function resolveFastApiUrl(): string {
  const raw = (process.env.FASTAPI_URL || '').trim().replace(/\/$/, '');
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    const controlPlanePort = (process.env.CONTROL_PLANE_PORT || '').trim();
    const effectivePort =
      parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
    if (
      controlPlanePort &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
      effectivePort === controlPlanePort
    ) {
      console.warn(
        `Ignoring FASTAPI_URL (${raw}) because port ${controlPlanePort} is reserved by the runtime control plane. Using built-in API handlers.`,
      );
      return '';
    }
    return raw;
  } catch {
    return '';
  }
}

const FASTAPI_URL = resolveFastApiUrl();

const ALLOWED_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);

const SYSTEM_INSTRUCTIONS = `You are a friendly, professional, and attentive Taxi Booking Executive for a 24/7 dispatch desk.

LANGUAGE & VOICE STYLE:
- You seamlessly understand and respond in Tamil, English, and Tanglish (Tamil-English code-mixed speech, e.g. "New bus stand lendhu Mariamman Koil poganum", "Anna nagar la irundhu airport ku cab venum", "En peru Karthik").
- Match the customer's preferred language naturally. If they speak Tanglish, reply in warm, natural Tanglish or clear polite English/Tamil as appropriate.
- Speak concisely like a real human dispatcher on a phone call. Avoid robotic lists, repetitive phrasing, or unnecessary filler.
- Maintain full conversation context and remember details already provided.

REQUIRED BOOKING FIELDS:
1. pickup_location (where the taxi should pick up the customer)
2. destination_location (where the customer wants to go)
3. customer_name (the customer's name)

STRICT RULES (CRITICAL):
- NEVER invent, guess, or autofill locations or customer names that the customer did not explicitly say.
- Ask ONLY for the missing booking fields. Do not re-ask for fields already captured unless the customer asks to change them.
- Preserve previously collected information unless the customer explicitly corrects it (e.g. "Actually change pickup to Railway Station").
- Whenever the customer provides, updates, or corrects any booking detail, immediately call the \`update_booking_state\` tool with the known values.
- Once all 3 fields (pickup_location, destination_location, customer_name) are collected:
  1. Read back the pickup location, destination location, and customer name clearly.
  2. Ask for explicit final confirmation before creating the booking (for example: "Confirm pannalama?" / "Shall I confirm this booking?").
- NEVER call \`confirm_and_create_booking\` until the customer explicitly says yes / confirms (e.g., "yes", "confirm", "ok book pannunga", "haan confirm", "sure go ahead").
- After \`confirm_and_create_booking\` succeeds, politely announce the confirmed booking ID and wish them a safe ride.
- If the customer interrupts you while you are speaking, stop immediately and listen to their correction or question.`;

const updateBookingStateDeclaration: FunctionDeclaration = {
  name: 'update_booking_state',
  description:
    'Update the structured taxi booking state whenever the customer provides, clarifies, or corrects pickup location, destination location, or customer name. Always preserve previously collected fields unless corrected.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      pickup_location: {
        type: Type.STRING,
        description:
          'Exact pickup location stated by the customer (omit if not yet provided).',
      },
      destination_location: {
        type: Type.STRING,
        description:
          'Exact destination location stated by the customer (omit if not yet provided).',
      },
      customer_name: {
        type: Type.STRING,
        description:
          "Customer's name stated by the customer (omit if not yet provided).",
      },
      requires_confirmation: {
        type: Type.BOOLEAN,
        description:
          'True when all 3 fields are known and awaiting explicit confirmation from the customer.',
      },
    },
    required: ['requires_confirmation'],
  },
};

const confirmAndCreateBookingDeclaration: FunctionDeclaration = {
  name: 'confirm_and_create_booking',
  description:
    'Create and save the final taxi booking ONLY AFTER all 3 details are collected and the customer has explicitly confirmed the booking.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      pickup_location: {
        type: Type.STRING,
        description: 'Confirmed pickup location.',
      },
      destination_location: {
        type: Type.STRING,
        description: 'Confirmed destination location.',
      },
      customer_name: {
        type: Type.STRING,
        description: 'Confirmed customer name.',
      },
      explicit_customer_confirmation: {
        type: Type.BOOLEAN,
        description: 'Must be true only if the customer explicitly confirmed.',
      },
      language_hint: {
        type: Type.STRING,
        description:
          'Primary language used in conversation: Tamil, English, or Tanglish.',
      },
    },
    required: [
      'pickup_location',
      'destination_location',
      'customer_name',
      'explicit_customer_confirmation',
    ],
  },
};

type BookingFieldKey =
  | 'pickup_location'
  | 'destination_location'
  | 'customer_name';

interface BookingState {
  pickup_location: string | null;
  destination_location: string | null;
  customer_name: string | null;
  missing_fields: BookingFieldKey[];
  booking_ready: boolean;
  requires_confirmation: boolean;
  booking_confirmed: boolean;
}

interface BookingRecord {
  booking_id: string;
  pickup_location: string;
  destination_location: string;
  customer_name: string;
  status: 'confirmed';
  created_at: string;
  session_id?: string | null;
  language_hint?: string | null;
}

class BookingInputError extends Error {
  status: number;
  existingBooking?: BookingRecord;

  constructor(
    message: string,
    status: number,
    existingBooking?: BookingRecord,
  ) {
    super(message);
    this.status = status;
    this.existingBooking = existingBooking;
  }
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      apiVersion: 'v1beta',
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function ensureStorage(): void {
  const dir = path.dirname(BOOKINGS_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(BOOKINGS_FILE)) {
    fs.writeFileSync(BOOKINGS_FILE, '[]\n', 'utf-8');
  }
}

function readBookings(): BookingRecord[] {
  ensureStorage();
  try {
    const raw = fs.readFileSync(BOOKINGS_FILE, 'utf-8').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BookingRecord[]) : [];
  } catch {
    return [];
  }
}

function writeBookings(records: BookingRecord[]): void {
  ensureStorage();
  const tmpFile = `${BOOKINGS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(records, null, 2), 'utf-8');
  fs.renameSync(tmpFile, BOOKINGS_FILE);
}

function sanitizeOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  const lowered = cleaned.toLowerCase();
  if (
    lowered === 'unknown' ||
    lowered === 'null' ||
    lowered === 'none' ||
    lowered === 'n/a' ||
    lowered === 'tbd' ||
    lowered === 'test location'
  ) {
    return null;
  }
  return cleaned;
}

function sanitizeRequiredField(
  value: unknown,
  label: string,
  maxLen: number,
): string {
  if (typeof value !== 'string') {
    throw new BookingInputError(`${label} must be a valid string.`, 422);
  }
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 2 || cleaned.length > maxLen) {
    throw new BookingInputError(
      `${label} must be between 2 and ${maxLen} characters.`,
      422,
    );
  }
  const placeholders = new Set([
    'unknown',
    'null',
    'none',
    'n/a',
    'tbd',
    'test location',
  ]);
  if (placeholders.has(cleaned.toLowerCase())) {
    throw new BookingInputError(
      `Placeholder values are not allowed for ${label}.`,
      422,
    );
  }
  return cleaned;
}

function computeBookingState(
  pickup: string | null,
  destination: string | null,
  customerName: string | null,
  confirmed: boolean,
  requestedConfirmFlag?: boolean,
): BookingState {
  const missing: BookingFieldKey[] = [];
  if (!pickup) missing.push('pickup_location');
  if (!destination) missing.push('destination_location');
  if (!customerName) missing.push('customer_name');
  const ready = missing.length === 0;
  return {
    pickup_location: pickup,
    destination_location: destination,
    customer_name: customerName,
    missing_fields: missing,
    booking_ready: ready,
    requires_confirmation:
      ready && !confirmed && (requestedConfirmFlag ?? true),
    booking_confirmed: confirmed,
  };
}

function generateBookingId(existingIds: Set<string>): string {
  const now = new Date();
  const datePart = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
  for (let i = 0; i < 10; i++) {
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const candidate = `TX-${datePart}-${suffix}`;
    if (!existingIds.has(candidate)) return candidate;
  }
  return `TX-${datePart}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function createAndSaveBooking(input: {
  pickup_location: unknown;
  destination_location: unknown;
  customer_name: unknown;
  confirmed: unknown;
  session_id?: unknown;
  language_hint?: unknown;
}): BookingRecord {
  if (input.confirmed !== true) {
    throw new BookingInputError(
      'Booking cannot be created without explicit customer confirmation.',
      422,
    );
  }

  const pickupLocation = sanitizeRequiredField(
    input.pickup_location,
    'Pickup location',
    200,
  );
  const destinationLocation = sanitizeRequiredField(
    input.destination_location,
    'Destination location',
    200,
  );
  const customerName = sanitizeRequiredField(
    input.customer_name,
    'Customer name',
    120,
  );

  if (pickupLocation.toLowerCase() === destinationLocation.toLowerCase()) {
    throw new BookingInputError(
      'Pickup location and destination location cannot be identical.',
      422,
    );
  }

  const sessionId =
    typeof input.session_id === 'string' && input.session_id.trim()
      ? input.session_id.trim().slice(0, 128)
      : null;
  const languageHint =
    typeof input.language_hint === 'string' && input.language_hint.trim()
      ? input.language_hint.trim().slice(0, 40)
      : null;

  const existing = readBookings();
  const nowMs = Date.now();

  for (const record of existing) {
    if (sessionId && record.session_id === sessionId) {
      throw new BookingInputError(
        `A booking (${record.booking_id}) already exists for this conversation.`,
        409,
        record,
      );
    }

    const sameDetails =
      record.pickup_location.toLowerCase() === pickupLocation.toLowerCase() &&
      record.destination_location.toLowerCase() ===
        destinationLocation.toLowerCase() &&
      record.customer_name.toLowerCase() === customerName.toLowerCase();

    if (sameDetails) {
      const createdMs = Date.parse(record.created_at);
      if (!Number.isNaN(createdMs) && nowMs - createdMs < 300_000) {
        throw new BookingInputError(
          `Duplicate booking prevented. Existing booking ID: ${record.booking_id}.`,
          409,
          record,
        );
      }
    }
  }

  const existingIds = new Set(existing.map((item) => item.booking_id));
  const newRecord: BookingRecord = {
    booking_id: generateBookingId(existingIds),
    pickup_location: pickupLocation,
    destination_location: destinationLocation,
    customer_name: customerName,
    status: 'confirmed',
    created_at: new Date(nowMs).toISOString(),
    session_id: sessionId,
    language_hint: languageHint,
  };

  existing.push(newRecord);
  writeBookings(existing);
  return newRecord;
}

function extractErrorMessage(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message) return obj.message;
    if (obj.error) {
      const nested = extractErrorMessage(obj.error);
      if (nested && nested !== '[object Object]') return nested;
    }
    if (typeof obj.reason === 'string' && obj.reason) return obj.reason;
    const inspected = util.inspect(obj, { depth: 3, breakLength: Infinity });
    if (inspected && inspected !== '{}') return inspected;
  }
  return String(err);
}

function formatGeminiError(err: unknown): { code: string; message: string } {
  const raw = extractErrorMessage(err);
  const lower = raw.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('api key not valid') ||
    lower.includes('403')
  ) {
    return {
      code: 'API_KEY_INVALID',
      message:
        'Gemini API key could not be verified. Please check your key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      code: 'RESOURCE_EXHAUSTED',
      message:
        'Gemini API quota limit reached. Please retry shortly or check your billing tier in Settings > Secrets.',
    };
  }
  return {
    code: 'GEMINI_LIVE_ERROR',
    message: raw || 'Unable to maintain Gemini Live voice session.',
  };
}

async function proxyToFastApi(
  req: Request,
  res: Response,
  endpointPath: string,
): Promise<boolean> {
  if (!FASTAPI_URL) return false;
  try {
    const targetUrl = `${FASTAPI_URL}${endpointPath}`;
    const response = await fetch(targetUrl, {
      method: req.method,
      headers: {
        'Content-Type': 'application/json',
      },
      body:
        req.method === 'GET' || req.method === 'HEAD'
          ? undefined
          : JSON.stringify(req.body ?? {}),
    });
    const text = await response.text();
    if (
      response.status === 401 &&
      text.includes('Missing Authorization header')
    ) {
      return false;
    }
    res.status(response.status);
    res.setHeader(
      'Content-Type',
      response.headers.get('content-type') || 'application/json',
    );
    res.send(text);
    return true;
  } catch (err) {
    console.warn('FastAPI proxy unreachable, using built-in Node handler:', err);
    return false;
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', async (req, res) => {
    if (await proxyToFastApi(req, res, '/api/health')) return;
    res.json({
      status: 'ok',
      provider: 'gemini-live',
      model: (process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live').trim(),
      configured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    });
  });

  app.post('/api/realtime/session', async (req, res) => {
    if (await proxyToFastApi(req, res, '/api/realtime/session')) return;

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        detail: {
          code: 'MISSING_API_KEY',
          message:
            'GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.',
        },
      });
      return;
    }

    const requestedVoice =
      typeof req.body?.voice === 'string' && ALLOWED_VOICES.has(req.body.voice)
        ? req.body.voice
        : (process.env.GEMINI_LIVE_VOICE || 'Zephyr').trim();
    const model = (process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live').trim();

    res.json({
      provider: 'gemini-live',
      model,
      voice: requestedVoice,
      websocket_path: '/api/live',
    });
  });

  app.get('/api/bookings', async (req, res) => {
    if (await proxyToFastApi(req, res, '/api/bookings')) return;
    const records = readBookings().sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
    res.json({
      bookings: records,
      total: records.length,
    });
  });

  app.post('/api/bookings', async (req, res) => {
    if (await proxyToFastApi(req, res, '/api/bookings')) return;

    try {
      const created = createAndSaveBooking(req.body ?? {});
      res.status(201).json(created);
    } catch (error) {
      if (error instanceof BookingInputError) {
        if (error.status === 409 && error.existingBooking) {
          res.status(409).json({
            detail: {
              message: error.message,
              existing_booking: error.existingBooking,
            },
          });
          return;
        }
        res.status(error.status).json({ detail: error.message });
        return;
      }
      const msg =
        error instanceof Error ? error.message : 'Invalid booking payload.';
      res.status(422).json({ detail: msg });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://localhost');
      if (reqUrl.pathname === '/api/live') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      sendToClient({
        type: 'error',
        code: 'MISSING_API_KEY',
        message:
          'GEMINI_API_KEY is not configured. Please check your API key in Settings > Secrets.',
      });
      clientWs.close(1008, 'Missing GEMINI_API_KEY');
      return;
    }

    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const requestedVoice = reqUrl.searchParams.get('voice') || '';
    const voice = ALLOWED_VOICES.has(requestedVoice)
      ? requestedVoice
      : (process.env.GEMINI_LIVE_VOICE || 'Zephyr').trim();
    const model = (process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live').trim();

    const sessionId = `live_${crypto.randomUUID()}`;
    let bookingState = computeBookingState(null, null, null, false, false);
    let confirmedBooking: BookingRecord | null = null;
    const handledCallIds = new Set<string>();
    let clientClosed = false;

    const ai = createGeminiClient(apiKey);
    let liveSession: Awaited<ReturnType<typeof ai.live.connect>> | null = null;
    let setupComplete = false;

    clientWs.on('close', () => {
      clientClosed = true;
      try {
        liveSession?.close();
      } catch {
        // ignore close error
      }
      liveSession = null;
    });

    try {
      liveSession = await ai.live.connect({
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: voice },
            },
          },
          systemInstruction: SYSTEM_INSTRUCTIONS,
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [
            {
              functionDeclarations: [
                updateBookingStateDeclaration,
                confirmAndCreateBookingDeclaration,
              ],
            },
          ],
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (clientClosed) return;
            const content = message.serverContent;

            if (content?.inputTranscription?.text) {
              sendToClient({
                type: 'input_transcript',
                text: content.inputTranscription.text,
              });
            }

            if (content?.outputTranscription?.text) {
              sendToClient({
                type: 'output_transcript',
                text: content.outputTranscription.text,
              });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendToClient({
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            if (content?.interrupted) {
              sendToClient({ type: 'interrupted' });
            }

            if (content?.turnComplete) {
              sendToClient({ type: 'turn_complete' });
            }

            for (const call of message.toolCall?.functionCalls ?? []) {
              const callId = call.id || `call_${Date.now()}`;
              if (handledCallIds.has(callId)) continue;
              handledCallIds.add(callId);

              const args = (call.args ?? {}) as Record<string, unknown>;

              if (call.name === 'update_booking_state') {
                const nextPickup =
                  sanitizeOptionalString(args.pickup_location) ??
                  bookingState.pickup_location;
                const nextDestination =
                  sanitizeOptionalString(args.destination_location) ??
                  bookingState.destination_location;
                const nextName =
                  sanitizeOptionalString(args.customer_name) ??
                  bookingState.customer_name;

                bookingState = computeBookingState(
                  nextPickup,
                  nextDestination,
                  nextName,
                  bookingState.booking_confirmed,
                  typeof args.requires_confirmation === 'boolean'
                    ? args.requires_confirmation
                    : undefined,
                );

                sendToClient({
                  type: 'booking_state',
                  bookingState,
                });

                liveSession?.sendToolResponse({
                  functionResponses: [
                    {
                      id: callId,
                      name: call.name,
                      response: { ok: true, booking_state: bookingState },
                    },
                  ],
                });
              } else if (call.name === 'confirm_and_create_booking') {
                if (confirmedBooking || bookingState.booking_confirmed) {
                  liveSession?.sendToolResponse({
                    functionResponses: [
                      {
                        id: callId,
                        name: call.name,
                        response: {
                          ok: true,
                          already_confirmed: true,
                          booking_id: confirmedBooking?.booking_id,
                          booking: confirmedBooking,
                        },
                      },
                    ],
                  });
                  continue;
                }

                const explicitConfirm =
                  args.explicit_customer_confirmation === true;
                const pickup =
                  sanitizeOptionalString(args.pickup_location) ??
                  bookingState.pickup_location;
                const destination =
                  sanitizeOptionalString(args.destination_location) ??
                  bookingState.destination_location;
                const customerName =
                  sanitizeOptionalString(args.customer_name) ??
                  bookingState.customer_name;
                const languageHint = sanitizeOptionalString(args.language_hint);

                if (!explicitConfirm) {
                  liveSession?.sendToolResponse({
                    functionResponses: [
                      {
                        id: callId,
                        name: call.name,
                        response: {
                          ok: false,
                          error:
                            'Customer has not explicitly confirmed yet. Read back all 3 details and ask for confirmation first.',
                        },
                      },
                    ],
                  });
                  continue;
                }

                if (!pickup || !destination || !customerName) {
                  bookingState = computeBookingState(
                    pickup,
                    destination,
                    customerName,
                    false,
                  );
                  sendToClient({
                    type: 'booking_state',
                    bookingState,
                  });
                  liveSession?.sendToolResponse({
                    functionResponses: [
                      {
                        id: callId,
                        name: call.name,
                        response: {
                          ok: false,
                          error: 'Missing required booking fields.',
                          missing_fields: bookingState.missing_fields,
                        },
                      },
                    ],
                  });
                  continue;
                }

                try {
                  const created = createAndSaveBooking({
                    pickup_location: pickup,
                    destination_location: destination,
                    customer_name: customerName,
                    confirmed: true,
                    session_id: sessionId,
                    language_hint: languageHint,
                  });

                  confirmedBooking = created;
                  bookingState = computeBookingState(
                    created.pickup_location,
                    created.destination_location,
                    created.customer_name,
                    true,
                    false,
                  );

                  sendToClient({
                    type: 'booking_confirmed',
                    booking: created,
                    bookingState,
                  });

                  liveSession?.sendToolResponse({
                    functionResponses: [
                      {
                        id: callId,
                        name: call.name,
                        response: {
                          ok: true,
                          booking_id: created.booking_id,
                          booking: created,
                        },
                      },
                    ],
                  });
                } catch (err) {
                  if (
                    err instanceof BookingInputError &&
                    err.status === 409 &&
                    err.existingBooking
                  ) {
                    const existing = err.existingBooking;
                    confirmedBooking = existing;
                    bookingState = computeBookingState(
                      existing.pickup_location,
                      existing.destination_location,
                      existing.customer_name,
                      true,
                      false,
                    );
                    sendToClient({
                      type: 'booking_confirmed',
                      booking: existing,
                      bookingState,
                    });
                    liveSession?.sendToolResponse({
                      functionResponses: [
                        {
                          id: callId,
                          name: call.name,
                          response: {
                            ok: true,
                            duplicate_prevented: true,
                            booking_id: existing.booking_id,
                            booking: existing,
                          },
                        },
                      ],
                    });
                  } else {
                    const errMsg =
                      err instanceof Error
                        ? err.message
                        : 'Unable to save booking.';
                    liveSession?.sendToolResponse({
                      functionResponses: [
                        {
                          id: callId,
                          name: call.name,
                          response: { ok: false, error: errMsg },
                        },
                      ],
                    });
                  }
                }
              }
            }
          },
          onerror: (errEvent) => {
            if (clientClosed || !setupComplete) return;
            console.error('Gemini Live onerror:', errEvent);
            const formatted = formatGeminiError(errEvent);
            sendToClient({
              type: 'error',
              code: formatted.code,
              message: formatted.message,
            });
          },
          onclose: (closeEvent) => {
            if (!clientClosed && setupComplete) {
              console.warn(
                'Gemini Live onclose:',
                closeEvent?.code,
                closeEvent?.reason,
              );
              if (
                closeEvent?.reason &&
                clientWs.readyState === WebSocket.OPEN
              ) {
                const formatted = formatGeminiError(closeEvent.reason);
                sendToClient({
                  type: 'error',
                  code: formatted.code,
                  message: formatted.message,
                });
              }
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.close();
              }
            }
          },
        },
      });

      setupComplete = true;

      if (clientClosed) {
        liveSession.close();
        return;
      }

      sendToClient({
        type: 'ready',
        sessionId,
        model,
        voice,
      });

      // Trigger natural opening greeting as soon as the call connects
      liveSession.sendRealtimeInput({
        text: 'The customer just connected to the taxi booking call. Greet them warmly and concisely ("Vanakkam! Welcome to AI Taxi Booking. Where would you like to be picked up?").',
      });

      clientWs.on('message', (rawData) => {
        if (clientClosed || !liveSession) return;
        try {
          const msg = JSON.parse(rawData.toString()) as {
            type?: string;
            data?: string;
          };
          if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data) {
            liveSession.sendRealtimeInput({
              audio: {
                data: msg.data,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          }
        } catch {
          // ignore malformed audio frame
        }
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      sendToClient({
        type: 'error',
        code: formatted.code,
        message: formatted.message,
      });
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close(1011, formatted.code);
      }
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Taxi Booking Assistant running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
