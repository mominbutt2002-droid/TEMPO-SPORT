import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, X, AlertCircle, Loader2 } from 'lucide-react';
import type { SupportMessage } from '../shared/catalog';

interface SupportAgentWidgetProps {
  open: boolean;
  onToggle: () => void;
  cartSummary: string;
  recentOrderNumbers: string[];
}

const STARTER_QUESTIONS = [
  'Как подобрать размер кроссовок Tempo Carbon Pro?',
  'Какие способы оплаты вы принимаете?',
  'Условия доставки и возврата в Ташкенте',
  'Что входит в клубный абонемент?',
];

export function SupportAgentWidget({
  open,
  onToggle,
  cartSummary,
  recentOrderNumbers,
}: SupportAgentWidgetProps) {
  const [messages, setMessages] = useState<SupportMessage[]>([
    {
      role: 'model',
      text: 'Здравствуйте! Я AI-консультант TEMPO SPORT. Подскажу по размерам экипировки, клубным абонементам, доставке и оплате картами через Stripe.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open, loading]);

  const requestReply = async (historyToSend: SupportMessage[]) => {
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/support/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyToSend,
          cartSummary,
          recentOrderNumbers,
          stream: true,
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error || 'Не удалось получить ответ от AI-поддержки.');
          return;
        }
        if (typeof data.reply === 'string' && data.reply.trim()) {
          setMessages((prev) => [...prev, { role: 'model', text: data.reply }]);
        }
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let streamMessageStarted = false;

      const appendDelta = (delta: string) => {
        if (!delta) return;
        if (!streamMessageStarted) {
          streamMessageStarted = true;
          setLoading(false);
          setMessages((prev) => [...prev, { role: 'model', text: delta }]);
        } else {
          setMessages((prev) => {
            if (prev.length === 0) return [{ role: 'model', text: delta }];
            const updated = [...prev];
            const lastIdx = updated.length - 1;
            updated[lastIdx] = {
              ...updated[lastIdx],
              text: updated[lastIdx].text + delta,
            };
            return updated;
          });
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr) continue;
          try {
            const payload = JSON.parse(payloadStr) as {
              delta?: string;
              error?: string;
              done?: boolean;
            };
            if (payload.error) {
              setError(payload.error);
            } else if (typeof payload.delta === 'string') {
              appendDelta(payload.delta);
            }
          } catch {
            // ignore malformed SSE chunk
          }
        }
      }
    } catch {
      setError('Ошибка сети при обращении к серверу поддержки.');
    } finally {
      setLoading(false);
    }
  };

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const nextHistory: SupportMessage[] = [
      ...messages,
      { role: 'user', text: trimmed },
    ];
    setMessages(nextHistory);
    setInput('');
    await requestReply(nextHistory);
  };

  const retryLastMessage = async () => {
    if (loading) return;
    await requestReply(messages);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  return (
    <>
      {/* Compact floating launcher (respects 15% mobile sticky height cap) */}
      {!open && (
        <button
          type="button"
          onClick={onToggle}
          aria-label="Открыть чат AI-поддержки"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2.5 px-4 py-3 rounded-lg bg-[#111214] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] text-white text-sm font-semibold shadow-lg transition-colors duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] dark:focus-visible:outline-[#60A5FA]"
        >
          <MessageSquare className="w-4 h-4 shrink-0" />
          <span>AI-поддержка</span>
        </button>
      )}

      {/* Support Chat Panel */}
      {open && (
        <aside
          aria-label="AI-агент поддержки клиентов"
          className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-[400px] h-[560px] max-h-[82vh] z-50 bg-white dark:bg-[#131C31] rounded-xl shadow-2xl border border-black/12 dark:border-white/15 flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-5 py-4 bg-[#111214] dark:bg-[#080D18] text-white flex items-center justify-between gap-3 border-b border-transparent dark:border-white/10">
            <div>
              <h3 className="font-[var(--font-display)] text-base font-semibold tracking-wide">
                Поддержка TEMPO SPORT
              </h3>
              <p className="text-xs text-white/70">
                AI-ассистент · Ответы по каталогу, доставке и оплате
              </p>
            </div>
            <button
              type="button"
              onClick={onToggle}
              aria-label="Свернуть чат поддержки"
              className="p-1.5 text-white/75 hover:text-white rounded-md cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Messages */}
          <div
            ref={listRef}
            className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F7F7F5] dark:bg-[#0B1120]"
          >
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex ${
                  msg.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                <div
                  className={`max-w-[85%] px-3.5 py-2.5 rounded-lg text-sm leading-relaxed whitespace-pre-line ${
                    msg.role === 'user'
                      ? 'bg-[#1D4ED8] dark:bg-[#3B82F6] text-white'
                      : 'bg-white dark:bg-[#131C31] text-[#111214] dark:text-[#F1F5F9] border border-black/[0.08] dark:border-white/10'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex justify-start">
                <div className="px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 text-xs text-[#5A5E66] dark:text-[#94A3B8] inline-flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
                  <span>Печатает ответ...</span>
                </div>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 text-xs text-red-800 dark:text-red-200 flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={retryLastMessage}
                  className="shrink-0 font-semibold text-red-900 dark:text-red-100 underline underline-offset-2 hover:text-red-700 dark:hover:text-white cursor-pointer"
                >
                  Повторить
                </button>
              </div>
            )}

            {/* Quick starter questions shown at start */}
            {messages.length <= 2 && !loading && (
              <div className="pt-2 space-y-1.5">
                <div className="text-[11px] font-medium text-[#5A5E66] dark:text-[#94A3B8]">
                  Частые вопросы:
                </div>
                <div className="flex flex-col gap-1.5">
                  {STARTER_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendMessage(q)}
                      className="text-left px-3 py-2 rounded-md bg-white dark:bg-[#131C31] hover:bg-[#EFF6FF] dark:hover:bg-[#1A2540] border border-black/10 dark:border-white/10 hover:border-[#1D4ED8] dark:hover:border-[#60A5FA] text-xs font-medium text-[#111214] dark:text-[#F1F5F9] transition-colors cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={handleSubmit}
            className="p-3 bg-white dark:bg-[#131C31] border-t border-black/[0.08] dark:border-white/10 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Задайте вопрос о товаре, доставке..."
              disabled={loading}
              className="flex-1 px-3.5 py-2.5 text-sm bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] placeholder:text-[#5A5E66] dark:placeholder:text-[#94A3B8] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA] disabled:bg-[#F7F7F5] dark:disabled:bg-[#0B1120]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Отправить сообщение"
              className="w-10 h-10 rounded-md bg-[#111214] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      )}
    </>
  );
}
