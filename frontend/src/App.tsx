import { AlertCircle, X } from 'lucide-react';
import { BookingDetailsPanel } from './components/BookingDetailsPanel';
import { ConversationFeed } from './components/ConversationFeed';
import { Header } from './components/Header';
import { VoiceCallPanel } from './components/VoiceCallPanel';
import { useRealtimeVoiceAgent } from './hooks/useRealtimeVoiceAgent';

export default function App() {
  const {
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
  } = useRealtimeVoiceAgent();

  const canReset =
    isConnected ||
    messages.length > 0 ||
    bookingState.pickup_location !== null ||
    bookingState.destination_location !== null ||
    bookingState.customer_name !== null ||
    confirmedBooking !== null ||
    errorMessage !== null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Header onResetConversation={resetConversation} canReset={canReset} />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {errorMessage && (
          <div
            role="alert"
            className="mb-6 flex items-start justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={clearError}
              aria-label="Dismiss error"
              className="rounded p-1 text-red-600 transition-colors hover:bg-red-100 hover:text-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-6 lg:col-span-7">
            <VoiceCallPanel
              status={status}
              isMuted={isMuted}
              isConnected={isConnected}
              audioLevel={audioLevel}
              selectedVoice={selectedVoice}
              onVoiceChange={setSelectedVoice}
              onStart={startConversation}
              onEnd={endConversation}
              onToggleMute={toggleMute}
            />

            <ConversationFeed messages={messages} isConnected={isConnected} />
          </div>

          <div className="lg:col-span-5">
            <BookingDetailsPanel
              bookingState={bookingState}
              confirmedBooking={confirmedBooking}
              savedBookings={savedBookings}
              isLoadingBookings={isLoadingBookings}
              isSavingBooking={isSavingBooking}
              onRefreshBookings={refreshBookings}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
