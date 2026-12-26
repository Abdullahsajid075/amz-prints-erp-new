import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useIsPhone } from '@/hooks/useIsPhone';
import AgentFace from './AgentFace';
import AgentWindow from './AgentWindow';
import { forgetUnsent } from './Composer';
import { openChatsFor, useAssistantChat } from './assistantChat';

/** The AI Agent button in the corner of every screen, and its chat window. */
export default function AgentDock() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const phone = useIsPhone();
  const { items, busy } = useAssistantChat();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState('');
  const button = useRef(null);
  const last = items.at(-1);
  const userId = String(user?.id || '');

  useEffect(() => { forgetUnsent(); openChatsFor(userId); }, [userId]);
  useEffect(() => { if (open) setSeen(last?.key || ''); }, [open, last?.key]);
  // On a phone the window covers the screen, so a link in it has to close it.
  useEffect(() => { if (phone) setOpen(false); }, [pathname, phone]);
  const close = useCallback(() => {
    setOpen(false);
    window.setTimeout(() => button.current?.focus({ preventScroll: true }));
  }, []);

  if (open) return <AgentWindow onClose={close} />;
  const waiting = !busy && last && last.from !== 'user' && seen && seen !== last.key;
  return (
    <button ref={button} type="button" className="erp-agent-button no-print" onClick={() => setOpen(true)} aria-label={waiting ? 'AI Agent, new answer' : 'AI Agent'} aria-haspopup="dialog" data-testid="assistant-open">
      <AgentFace />
      <span className="erp-agent-name">AI Agent</span>
      {(waiting || busy) && <i className="erp-agent-news" data-busy={!!busy || undefined} />}
    </button>
  );
}
