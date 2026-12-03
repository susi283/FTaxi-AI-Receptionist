# AI Taxi Booking Voice Agent

A continuous, hands-free voice taxi booking web application powered by **React + Vite**, **Python FastAPI / Express**, and the **Gemini Live API (`gemini-3.8-live`)** with automatic Voice Activity Detection (VAD) and barge-in interruption handling.

Customers click **Start Conversation** once and speak naturally in **Tamil, English, or Tanglish**. The assistant continuously listens, detects speech boundaries automatically, responds with low-latency Realtime voice audio, handles interruptions immediately, captures and validates booking details, asks for explicit confirmation, and persists confirmed rides into a JSON file.

---

## Project Structure

```text
├── backend/
│   ├── main.py                     # FastAPI app entrypoint & CORS config
│   ├── config.py                   # Environment loader (GEMINI_API_KEY, model, paths)
│   ├── models/
│   │   └── booking.py              # Pydantic validation models & booking state schema
│   ├── routes/
│   │   ├── realtime.py             # /api/realtime/session & /api/live WebSocket
│   │   └── bookings.py             # GET & POST /api/bookings
│   ├── services/
│   │   ├── booking_service.py      # Thread-safe atomic JSON storage & duplicate prevention
│   │   └── realtime_prompt.py      # Bilingual dispatch instructions & tool schemas
│   ├── data/
│   │   └── bookings.json           # Saved confirmed taxi bookings
│   ├── tests/
│   │   └── test_bookings.py        # Unit tests for validation & duplicate prevention
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── index.css
│       ├── types/
│       │   └── booking.ts          # TypeScript interfaces
│       ├── services/
│       │   └── api.ts              # Backend API client
│       ├── hooks/
│       │   └── useRealtimeVoiceAgent.ts # Continuous 16kHz/24kHz Gemini Live voice hook
│       └── components/
│           ├── Header.tsx
│           ├── VoiceCallPanel.tsx
│           ├── ConversationFeed.tsx
│           └── BookingDetailsPanel.tsx
├── server.ts                       # Node/Express + Vite server & Gemini Live WebSocket bridge
├── index.html
├── package.json
├── vite.config.ts
└── .env.example
```

---

## Setup & Execution

### 1. Configure Environment Variables

In Google AI Studio, your `GEMINI_API_KEY` is configured automatically via **Settings > Secrets**.

For local execution, copy the environment template and set your key:

```bash
cp .env.example .env
```

Edit `.env`:

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_LIVE_MODEL=gemini-3.8-live
GEMINI_LIVE_VOICE=Zephyr
```

### 2. Run the Application

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in a modern browser and allow microphone access when clicking **Start Conversation**.

### 3. Optional Standalone Python FastAPI Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8001 --reload
```
