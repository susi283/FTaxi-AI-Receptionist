import { useEffect, useRef } from 'react';
import { MessageSquare } from 'lucide-react';
import type { TranscriptMessage } from '../types/booking';

interface ConversationFeedProps {
  messages: TranscriptMessage[];
  isConnected: boolean;
}

export function ConversationFeed({
  messages,
  isConnected,
}: ConversationFeedProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  return (
    <section
      id="conversation-history"
      aria-labelledby="transcript-heading"
      className="flex flex-col rounded-xl border border-slate-200 bg-white"
    >
      <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
        <div>
          <h2
            id="transcript-heading"
            className="text-base font-semibold text-slate-900"
          >
            Conversation History
          </h2>
          <p className="text-xs text-slate-500">
            Live speech transcript · {messages.length}{' '}
            {messages.length === 1 ? 'message' : 'messages'}
          </p>
        </div>

        <span className="font-mono text-xs text-slate-500 tabular-nums">
          {isConnected ? 'Listening' : 'Standby'}
        </span>
      </div>

      <div className="h-[380px] overflow-y-auto px-6 py-5">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <MessageSquare
              className="h-8 w-8 text-slate-300"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-slate-700">
              No conversation messages yet
            </p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              Click Start Conversation and speak naturally — for example:
              &ldquo;New bus stand lendhu Mariamman Koil poganum&rdquo; or
              &ldquo;I need a cab from Airport to T Nagar.&rdquo;
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {messages.map((msg) => {
              const isCustomer = msg.role === 'customer';
              return (
                <div key={msg.id} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-3">
                    <span
                      className={`text-xs font-semibold ${
                        isCustomer ? 'text-blue-700' : 'text-slate-900'
                      }`}
                    >
                      {isCustomer ? 'Customer' : 'AI Booking Executive'}
                    </span>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      {msg.timestamp}
                      {msg.interrupted ? ' · Interrupted' : ''}
                      {msg.isStreaming ? ' · Speaking' : ''}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                    {msg.text}
                  </p>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </div>
    </section>
  );
}
