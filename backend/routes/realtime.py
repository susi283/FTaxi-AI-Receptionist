from typing import Optional
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field

from config import settings
from services.realtime_prompt import SYSTEM_INSTRUCTIONS

router = APIRouter(prefix="/api", tags=["live"])

ALLOWED_VOICES = {"Puck", "Charon", "Kore", "Fenrir", "Zephyr"}


class LiveSessionInfoRequest(BaseModel):
    voice: Optional[str] = Field(default=None, max_length=40)


class LiveSessionInfoResponse(BaseModel):
    provider: str
    model: str
    voice: str
    websocket_path: str


@router.post("/realtime/session", response_model=LiveSessionInfoResponse)
async def get_live_session_info(
    body: Optional[LiveSessionInfoRequest] = None,
) -> LiveSessionInfoResponse:
    if not settings.GEMINI_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "MISSING_API_KEY",
                "message": (
                    "GEMINI_API_KEY is not configured on the backend server. "
                    "Add it in Settings > Secrets or backend/.env."
                ),
            },
        )

    voice = (
        body.voice
        if body and body.voice and body.voice in ALLOWED_VOICES
        else settings.GEMINI_LIVE_VOICE
    )
    return LiveSessionInfoResponse(
        provider="gemini-live",
        model=settings.GEMINI_LIVE_MODEL,
        voice=voice,
        websocket_path="/api/live",
    )


@router.websocket("/live")
async def gemini_live_ws(websocket: WebSocket) -> None:
    await websocket.accept()
    if not settings.GEMINI_API_KEY:
        await websocket.send_json(
            {
                "type": "error",
                "code": "MISSING_API_KEY",
                "message": "GEMINI_API_KEY is not configured on the backend server.",
            }
        )
        await websocket.close(code=1008)
        return

    try:
        from google import genai
        from google.genai import types
    except ImportError:
        await websocket.send_json(
            {
                "type": "error",
                "message": "google-genai package is not installed in the Python environment.",
            }
        )
        await websocket.close(code=1011)
        return

    voice = websocket.query_params.get("voice") or settings.GEMINI_LIVE_VOICE
    if voice not in ALLOWED_VOICES:
        voice = settings.GEMINI_LIVE_VOICE

    client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(api_version="v1beta"),
    )
    config = types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        speech_config=types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice)
            )
        ),
        system_instruction=SYSTEM_INSTRUCTIONS,
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )

    try:
        async with client.aio.live.connect(
            model=settings.GEMINI_LIVE_MODEL, config=config
        ) as session:
            await websocket.send_json(
                {
                    "type": "ready",
                    "model": settings.GEMINI_LIVE_MODEL,
                    "voice": voice,
                }
            )
            while True:
                msg = await websocket.receive_json()
                if msg.get("type") == "audio" and msg.get("data"):
                    await session.send_realtime_input(
                        audio=types.Blob(
                            data=msg["data"],
                            mime_type="audio/pcm;rate=16000",
                        )
                    )
    except WebSocketDisconnect:
        return
    except Exception as exc:
        try:
            await websocket.send_json({"type": "error", "message": str(exc)})
        except Exception:
            pass
