from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import settings
from routes.bookings import router as bookings_router
from routes.realtime import router as realtime_router

app = FastAPI(
    title="AI Taxi Booking Voice Agent API",
    version="1.0.0",
    description="Backend API for OpenAI Realtime WebRTC taxi booking sessions and JSON persistence.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

app.include_router(realtime_router)
app.include_router(bookings_router)


@app.get("/api/health")
async def health_check() -> dict[str, str]:
    return {"status": "ok"}
