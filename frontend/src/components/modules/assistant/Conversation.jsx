import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AssistantCard from './AssistantCard';
import { answerSeen, askAgain } from './assistantChat';

/** A new answer appears letter by letter, in at most about a second. */
function Reply({ text, animate }) {
  const [shown, setShown] = useState(() => (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : text.length));
  useEffect(() => {
    if (shown >= text.length) return undefined;
    const frame = requestAnimationFrame(() => setShown((n) => n + Math.max(2, Math.ceil(text.length / 60))));
    return () => cancelAnimationFrame(frame);
  }, [shown, text.length]);
  return (
    <p dir="auto" className="erp-agent-bubble" data-testid="assistant-reply">
      {shown < text.length ? <><span className="sr-only">{text}</span><span aria-hidden="true">{text.slice(0, shown)}</span></> : text}
    </p>
  );
}

const Message = memo(function Message({ item, animate }) {
  if (item.card) return <AssistantCard item={item} />;
  if (item.from === 'user') {
    return (
      <div className="erp-agent-bubble" data-mine data-testid="assistant-user-message">
        {item.pictures.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {item.pictures.map((src, index) => <img key={index} src={src} alt="Sent" className="max-h-44 rounded-lg object-contain" />)}
          </div>
        )}
        {item.text && <p dir="auto">{item.text}</p>}
      </div>
    );
  }
  if (item.from === 'error') {
    return <p role="alert" className="max-w-[88%] rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800" data-testid="assistant-error">{item.text}</p>;
  }
  return <Reply text={item.text} animate={animate} />;
});

/** The messages. It stays at the newest one unless the person has scrolled up to read. */
export default function Conversation({ chat, sent, children }) {
  const scroller = useRef(null);
  const content = useRef(null);
  const following = useRef(true);
  const toEnd = () => { scroller.current.scrollTop = scroller.current.scrollHeight; };

  useEffect(() => {
    const observer = new ResizeObserver(() => { if (following.current) toEnd(); });
    observer.observe(content.current);
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => answerSeen, []);
  useLayoutEffect(() => { following.current = true; toEnd(); }, [sent, chat.id]);

  const onScroll = ({ currentTarget: el }) => { following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };
  return (
    <div ref={scroller} className="erp-agent-scroll" onScroll={onScroll} aria-live="polite">
      <div ref={content} className="flex flex-col gap-3 p-3">
        {chat.items.length ? chat.items.map((item) => <Message key={item.key} item={item} animate={chat.typing === item.key} />) : children}
        {chat.busy && (
          <p className="erp-agent-bubble flex items-center gap-2 text-sm text-gray-600" data-testid="assistant-busy">
            <span className="erp-agent-dots" aria-hidden="true"><i /><i /><i /></span>{chat.busy}
          </p>
        )}
        {chat.retry && !chat.busy && (
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={askAgain} data-testid="assistant-retry"><RotateCcw className="mr-1.5 h-4 w-4" />Try again</Button>
        )}
      </div>
    </div>
  );
}
