import { useCallback, useEffect, useRef, useState } from 'react';
import { createRealtimeSession, fetchBookings } from '../services/api';
import type {
  BookingFieldKey,
  BookingRecord,
  BookingState,
  TranscriptMessage,
  VoiceSessionStatus,
} from '../types/booking';

const ALL_FIELDS: BookingFieldKey[] = [
  'pickup_location',
  'destination_location',
  'customer_name',
];

export const INITIAL_BOOKING_STATE: BookingState = {
  pickup_location: null,
  destination_location: null,
  customer_name: null,
  missing_fields: [...ALL_FIELDS],
  booking_ready: false,
  requires_confirmation: false,
  booking_confirmed: false,
};

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function downsampleTo16k(
  input: Float32Array,
  inputSampleRate: number,
): Float32Array {
  if (inputSampleRate === 16000) return input;
  const ratio = inputSampleRate / 16000;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const nextIdx = Math.min(idx + 1, input.length - 1);
    output[i] = input[idx] * (1 - frac) + input[nextIdx] * frac;
  }
  return output;
}

function float32ToInt16Base64(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(
      i * 2,
      clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
      true,
    );
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export interface UseRealtimeVoiceAgentResult {
  status: VoiceSessionStatus;
  isMuted: boolean;
  isConnected: boolean;
  audioLevel: number;
  errorMessage: string | null;
  messages: TranscriptMessage[];
  bookingState: BookingState;
  confirmedBooking: BookingRecord | null;
  savedBookings: BookingRecord[];
  isLoadingBookings: boolean;
  isSavingBooking: boolean;
  selectedVoice: string;
  setSelectedVoice: (voice: string) => void;
  startConversation: () => Promise<void>;
  endConversation: () => void;
  toggleMute: () => void;
  resetConversation: () => void;
  refreshBookings: () => Promise<void>;
  clearError: () => void;
}

export function useRealtimeVoiceAgent(): UseRealtimeVoiceAgentResult {
  const [status, setStatus] = useState<VoiceSessionStatus>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [bookingState, setBookingState] = useState<BookingState>(
    INITIAL_BOOKING_STATE,
  );
  const [confirmedBooking, setConfirmedBooking] =
    useState<BookingRecord | null>(null);
  const [savedBookings, setSavedBookings] = useState<BookingRecord[]>([]);
  const [isLoadingBookings, setIsLoadingBookings] = useState(true);
  const [isSavingBooking, setIsSavingBooking] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState<string>('Zephyr');

  // WebSocket & Web Audio Refs
  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);

  // State Refs for callbacks
  const isMutedRef = useRef(false);
  const statusRef = useRef<VoiceSessionStatus>('idle');
  const lastVoiceDetectedAtRef = useRef<number>(0);
  const turnCompleteReceivedRef = useRef<boolean>(true);
  const activeAssistantMsgIdRef = useRef<string | null>(null);
  const activeCustomerMsgIdRef = useRef<string | null>(null);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const refreshBookings = useCallback(async () => {
    setIsLoadingBookings(true);
    try {
      const list = await fetchBookings();
      setSavedBookings(list);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to fetch saved bookings.';
      setErrorMessage(message);
    } finally {
      setIsLoadingBookings(false);
    }
  }, []);

  useEffect(() => {
    void refreshBookings();
  }, [refreshBookings]);

  const stopAllPlayback = useCallback(() => {
    activeSourcesRef.current.forEach((source) => {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // ignore already stopped source
      }
    });
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const cleanupResources = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    stopAllPlayback();

    if (wsRef.current) {
      try {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.onclose = null;
        wsRef.current.close();
      } catch {
        // ignore close error
      }
      wsRef.current = null;
    }

    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {
        // ignore disconnect error
      }
      processorRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore stop error
        }
      });
      micStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      try {
        void inputAudioCtxRef.current.close();
      } catch {
        // ignore close
      }
      inputAudioCtxRef.current = null;
    }

    if (outputAudioCtxRef.current) {
      try {
        void outputAudioCtxRef.current.close();
      } catch {
        // ignore close
      }
      outputAudioCtxRef.current = null;
    }

    analyserRef.current = null;
    activeAssistantMsgIdRef.current = null;
    activeCustomerMsgIdRef.current = null;
    turnCompleteReceivedRef.current = true;
    setIsSavingBooking(false);
    setAudioLevel(0);
  }, [stopAllPlayback]);

  useEffect(() => {
    return () => {
      cleanupResources();
    };
  }, [cleanupResources]);

  const appendTranscriptChunk = useCallback(
    (
      role: 'customer' | 'assistant',
      chunkText: string,
      options?: { isStreaming?: boolean },
    ) => {
      const cleaned = chunkText;
      if (!cleaned) return;

      const msgIdRef =
        role === 'customer' ? activeCustomerMsgIdRef : activeAssistantMsgIdRef;
      let targetId = msgIdRef.current;
      if (!targetId) {
        targetId = `${role}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        msgIdRef.current = targetId;
      }

      const resolvedId = targetId;
      setMessages((prev) => {
        const index = prev.findIndex((m) => m.id === resolvedId);
        if (index === -1) {
          return [
            ...prev,
            {
              id: resolvedId,
              role,
              text: cleaned,
              timestamp: nowTimeLabel(),
              isStreaming: options?.isStreaming ?? true,
              interrupted: false,
            },
          ];
        }
        const next = [...prev];
        const existing = next[index];
        next[index] = {
          ...existing,
          text: `${existing.text}${cleaned}`,
          isStreaming: options?.isStreaming ?? existing.isStreaming,
        };
        return next;
      });
    },
    [],
  );

  const finalizeMessage = useCallback(
    (role: 'customer' | 'assistant', interrupted = false) => {
      const msgIdRef =
        role === 'customer' ? activeCustomerMsgIdRef : activeAssistantMsgIdRef;
      const targetId = msgIdRef.current;
      if (!targetId) return;

      setMessages((prev) =>
        prev.map((m) =>
          m.id === targetId
            ? {
                ...m,
                text: m.text.trim(),
                isStreaming: false,
                interrupted: interrupted || m.interrupted,
              }
            : m,
        ),
      );
      msgIdRef.current = null;
    },
    [],
  );

  const playAudioChunk = useCallback((base64Pcm: string) => {
    const ctx = outputAudioCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const samples = base64ToFloat32Pcm(base64Pcm);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    turnCompleteReceivedRef.current = false;
    setStatus('ai_speaking');

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (
        activeSourcesRef.current.size === 0 &&
        turnCompleteReceivedRef.current &&
        statusRef.current === 'ai_speaking'
      ) {
        setStatus(isMutedRef.current ? 'muted' : 'listening');
      }
    };

    source.start(startAt);
  }, []);

  const handleServerMessage = useCallback(
    (payload: Record<string, unknown>) => {
      const type = typeof payload.type === 'string' ? payload.type : '';

      switch (type) {
        case 'ready': {
          setStatus(isMutedRef.current ? 'muted' : 'listening');
          break;
        }

        case 'input_transcript': {
          const text = typeof payload.text === 'string' ? payload.text : '';
          if (text) {
            finalizeMessage('assistant', false);
            appendTranscriptChunk('customer', text, { isStreaming: true });
          }
          break;
        }

        case 'output_transcript': {
          const text = typeof payload.text === 'string' ? payload.text : '';
          if (text) {
            finalizeMessage('customer', false);
            appendTranscriptChunk('assistant', text, { isStreaming: true });
          }
          break;
        }

        case 'audio': {
          const data = typeof payload.data === 'string' ? payload.data : '';
          if (data) {
            finalizeMessage('customer', false);
            playAudioChunk(data);
          }
          break;
        }

        case 'interrupted': {
          stopAllPlayback();
          turnCompleteReceivedRef.current = true;
          finalizeMessage('assistant', true);
          if (statusRef.current !== 'idle' && statusRef.current !== 'error') {
            setStatus(isMutedRef.current ? 'muted' : 'listening');
          }
          break;
        }

        case 'turn_complete': {
          turnCompleteReceivedRef.current = true;
          finalizeMessage('assistant', false);
          if (
            activeSourcesRef.current.size === 0 &&
            statusRef.current !== 'idle' &&
            statusRef.current !== 'error'
          ) {
            setStatus(isMutedRef.current ? 'muted' : 'listening');
          }
          break;
        }

        case 'booking_state': {
          if (
            payload.bookingState &&
            typeof payload.bookingState === 'object'
          ) {
            setBookingState(payload.bookingState as BookingState);
          }
          break;
        }

        case 'booking_confirmed': {
          setIsSavingBooking(false);
          if (
            payload.bookingState &&
            typeof payload.bookingState === 'object'
          ) {
            setBookingState(payload.bookingState as BookingState);
          }
          if (payload.booking && typeof payload.booking === 'object') {
            setConfirmedBooking(payload.booking as BookingRecord);
            void refreshBookings();
          }
          break;
        }

        case 'error': {
          const msg =
            typeof payload.message === 'string'
              ? payload.message
              : 'Voice session encountered an error.';
          setErrorMessage(msg);
          cleanupResources();
          setStatus('error');
          break;
        }

        default:
          break;
      }
    },
    [
      appendTranscriptChunk,
      cleanupResources,
      finalizeMessage,
      playAudioChunk,
      refreshBookings,
      stopAllPlayback,
    ],
  );

  const startConversation = useCallback(async () => {
    if (statusRef.current === 'connecting' || wsRef.current) {
      return;
    }

    setErrorMessage(null);
    setStatus('connecting');
    isMutedRef.current = false;
    setIsMuted(false);

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          'Microphone access is not supported in this browser or context.',
        );
      }

      // Verify backend GEMINI_API_KEY readiness before opening stream
      const sessionInfo = await createRealtimeSession(selectedVoice);

      // 1. Request microphone once and keep active across turns
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Web Audio API is not supported in this browser.');
      }

      // 2. 16kHz Input AudioContext + 24kHz Output AudioContext
      const inputCtx = new AudioCtx({ sampleRate: 16000 });
      const outputCtx = new AudioCtx({ sampleRate: 24000 });
      inputAudioCtxRef.current = inputCtx;
      outputAudioCtxRef.current = outputCtx;

      if (inputCtx.state === 'suspended') {
        await inputCtx.resume();
      }
      if (outputCtx.state === 'suspended') {
        await outputCtx.resume();
      }

      // 3. Connect WebSocket to server Gemini Live bridge
      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProtocol}//${window.location.host}${sessionInfo.websocket_path || '/api/live'}?voice=${encodeURIComponent(sessionInfo.voice || selectedVoice)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data as string) as Record<
            string,
            unknown
          >;
          handleServerMessage(parsed);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        setErrorMessage('Unable to connect to the live voice server.');
        cleanupResources();
        setStatus('error');
      };

      ws.onclose = () => {
        if (
          statusRef.current !== 'idle' &&
          statusRef.current !== 'error'
        ) {
          cleanupResources();
          setStatus('idle');
        }
      };

      // 4. Mic capture & AnalyserNode setup
      const source = inputCtx.createMediaStreamSource(stream);
      const analyser = inputCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);
      processorRef.current = processor;

      processor.onaudioprocess = (audioEvent) => {
        const activeWs = wsRef.current;
        if (
          !activeWs ||
          activeWs.readyState !== WebSocket.OPEN ||
          isMutedRef.current
        ) {
          return;
        }
        const channelData = audioEvent.inputBuffer.getChannelData(0);
        const pcm16k = downsampleTo16k(channelData, inputCtx.sampleRate);
        const base64Audio = float32ToInt16Base64(pcm16k);
        activeWs.send(JSON.stringify({ type: 'audio', data: base64Audio }));
      };

      // 5. Real-time audio level meter & customer speaking indicator
      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(freqData);
        let sum = 0;
        for (let i = 0; i < freqData.length; i++) {
          sum += freqData[i];
        }
        const normalized = Math.min(1, sum / freqData.length / 64);
        const level = isMutedRef.current ? 0 : normalized;
        setAudioLevel(level);

        const now = Date.now();
        if (
          !isMutedRef.current &&
          activeSourcesRef.current.size === 0 &&
          statusRef.current !== 'connecting' &&
          statusRef.current !== 'idle' &&
          statusRef.current !== 'error'
        ) {
          if (level > 0.14) {
            lastVoiceDetectedAtRef.current = now;
            if (statusRef.current !== 'customer_speaking') {
              setStatus('customer_speaking');
            }
          } else if (
            statusRef.current === 'customer_speaking' &&
            now - lastVoiceDetectedAtRef.current > 450
          ) {
            setStatus('listening');
          }
        }

        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      cleanupResources();
      let message =
        err instanceof Error
          ? err.message
          : 'Unable to start voice conversation.';
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        message =
          'Microphone permission was denied. Please allow microphone access in your browser and click Start Conversation.';
      } else if (err instanceof DOMException && err.name === 'NotFoundError') {
        message = 'No microphone device was detected on your system.';
      }
      setErrorMessage(message);
      setStatus('error');
    }
  }, [cleanupResources, handleServerMessage, selectedVoice]);

  const endConversation = useCallback(() => {
    cleanupResources();
    setIsMuted(false);
    isMutedRef.current = false;
    setStatus('idle');
  }, [cleanupResources]);

  const toggleMute = useCallback(() => {
    const stream = micStreamRef.current;
    if (!stream) return;
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    if (nextMuted) {
      setAudioLevel(0);
      if (statusRef.current !== 'ai_speaking') {
        setStatus('muted');
      }
    } else if (statusRef.current === 'muted') {
      setStatus('listening');
    }
  }, []);

  const resetConversation = useCallback(() => {
    cleanupResources();
    setIsMuted(false);
    isMutedRef.current = false;
    setErrorMessage(null);
    setMessages([]);
    setBookingState(INITIAL_BOOKING_STATE);
    setConfirmedBooking(null);
    setStatus('idle');
  }, [cleanupResources]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
    if (statusRef.current === 'error') {
      setStatus('idle');
    }
  }, []);

  const isConnected =
    status === 'listening' ||
    status === 'customer_speaking' ||
    status === 'ai_speaking' ||
    status === 'muted';

  return {
    status,
    isMuted,
    isConnected,
    audioLevel,
    errorMessage,
    messages,
    bookingState,
    confirmedBooking,
    savedBookings,
    isLoadingBookings,
    isSavingBooking,
    selectedVoice,
    setSelectedVoice,
    startConversation,
    endConversation,
    toggleMute,
    resetConversation,
    refreshBookings,
    clearError,
  };
}
