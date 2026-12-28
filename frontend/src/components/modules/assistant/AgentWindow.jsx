import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Eraser, GraduationCap, History, SquarePen, Trash2, UserCog, X } from 'lucide-react';
import { toast } from 'sonner';
import BackCloses from '@/components/ui/back-closes';
import { useAuth } from '@/context/AuthContext';
import { assistantAPI } from '@/services/api';
import AgentAccess from './AgentAccess';
import AgentFace from './AgentFace';
import AgentLessons from './AgentLessons';
import Composer from './Composer';
import Conversation from './Conversation';
import { deleteChats, newChat, openChat, useAssistantChat } from './assistantChat';

const EXAMPLES = [
  { module: 'orders', text: 'Ali Traders ka order: 1000 visiting cards, delivery Monday' },
  { module: 'reports', text: 'Is mahine ki business report PDF mein do' },
  { module: 'purchases', text: 'Vendor ke liye purchase order bana do' },
  { module: 'purchases', text: 'Yeh vendor ka bill hai, maal stock mein daal do' },
  { module: 'warehouse', text: 'Kaun se items khatam hone wale hain?' },
  { module: 'calculator', text: 'Offset ka rate nikalo: 1000 letterhead, A4, 4 colour' },
  { module: 'customers', text: 'Sab se zyada udhaar kis customer ka hai?' },
];
const when = (at) => new Date(at).toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const failed = (err) => toast.error(err.message || 'The chat could not be read.');

function Chats({ chats, current, onOpen }) {
  const remove = (ids, question) => { if (window.confirm(question)) deleteChats(ids).catch(failed); };
  if (!chats.length) return <p className="p-4 text-sm text-gray-600">No chats yet. Your chats show here, and only you see them.</p>;
  return (
    <div className="erp-agent-scroll p-3" data-testid="assistant-chats">
      <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
        {chats.map((row) => (
          <li key={row.id} className="flex items-center">
            <button type="button" onClick={() => onOpen(row.id)} aria-current={row.id === current || undefined} className="min-h-[52px] min-w-0 flex-1 px-3 py-2 text-left aria-[current]:font-semibold">
              <span dir="auto" className="block truncate text-gray-900">{row.title}</span>
              <span className="text-xs font-normal text-gray-600">{when(row.at)}</span>
            </button>
            <button type="button" className="erp-agent-icon mr-1" aria-label={`Delete chat ${row.title}`} title="Delete" onClick={() => remove([row.id], 'Delete this chat?')}><Trash2 className="h-4 w-4" /></button>
          </li>
        ))}
      </ul>
      <button type="button" className="mt-3 min-h-[44px] text-sm font-medium text-red-700 underline" onClick={() => remove(undefined, 'Delete all your chats? Saved orders and items stay in the ERP.')} data-testid="assistant-delete-all">Delete all chats</button>
      <p className="mt-1 text-xs text-gray-600">Chats are kept in this browser, the last 30.</p>
    </div>
  );
}

export default function AgentWindow({ onClose }) {
  const { user, hasFullAccess: isAdmin, canAccessModule } = useAuth();
  const chat = useAssistantChat();
  const [status, setStatus] = useState(null);
  const [view, setView] = useState('chat');
  const [sent, setSent] = useState(0);
  const [example, setExample] = useState(null);
  const panel = useRef(null);

  useEffect(() => { assistantAPI.status().then((res) => setStatus(res.data)).catch(() => {}); }, []);
  useEffect(() => {
    const onKey = (event) => {
      // Escape in a dialog above belongs to that dialog. The phone's back button arrives on the document.
      if (event.key === 'Escape' && !event.defaultPrevented && (event.target === document || panel.current?.contains(event.target))) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const onSent = useCallback(() => setSent((n) => n + 1), []);
  const notReady = !!status && !status.configured;
  const start = () => { newChat(); setView('chat'); };
  const clear = () => { if (window.confirm('Clear this chat? Saved orders and items stay in the ERP.')) deleteChats([chat.id]).catch(failed); };

  return (
    <section ref={panel} className="erp-agent-window no-print" role="dialog" aria-label="AI Agent" data-testid="assistant-window">
      <BackCloses />
      <header className="erp-agent-head">
        {view === 'chat'
          ? <AgentFace />
          : <button type="button" className="erp-agent-icon" aria-label="Back to the chat" onClick={() => setView('chat')}><ArrowLeft className="h-5 w-5" /></button>}
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-lg font-bold leading-tight text-ink">{{ chat: 'AI Agent', chats: 'My chats', access: 'Who can use it', lessons: 'What it has learned' }[view]}</h2>
          {view === 'chat' && <p className="truncate text-xs text-gray-600">AI can make mistakes</p>}
        </div>
        {view === 'chat' && chat.items.length > 0 && <button type="button" className="erp-agent-icon" aria-label="Clear chat" title="Clear chat" onClick={clear} data-testid="assistant-clear"><Eraser className="h-5 w-5" /></button>}
        {['chat', 'chats'].includes(view) && <button type="button" className="erp-agent-icon" aria-label="New chat" title="New chat" onClick={start} data-testid="assistant-new"><SquarePen className="h-5 w-5" /></button>}
        {view === 'chat' && <button type="button" className="erp-agent-icon" aria-label="My chats" title="My chats" onClick={() => setView('chats')} data-testid="assistant-history"><History className="h-5 w-5" /></button>}
        {view === 'chats' && isAdmin && <button type="button" className="erp-agent-icon" aria-label="What it has learned" title="What it has learned" onClick={() => setView('lessons')} data-testid="assistant-lessons-open"><GraduationCap className="h-5 w-5" /></button>}
        {view === 'chats' && isAdmin && <button type="button" className="erp-agent-icon" aria-label="Who can use it" title="Who can use it" onClick={() => setView('access')} data-testid="assistant-access-open"><UserCog className="h-5 w-5" /></button>}
        <button type="button" className="erp-agent-icon" aria-label="Close" title="Close" onClick={onClose} data-testid="assistant-close"><X className="h-5 w-5" /></button>
      </header>

      {view === 'chats' && <Chats chats={chat.chats} current={chat.id} onOpen={(id) => { openChat(id).catch(failed); setView('chat'); }} />}
      {view === 'access' && <AgentAccess />}
      {view === 'lessons' && <AgentLessons />}
      {view === 'chat' && (
        <>
          <Conversation chat={chat} sent={sent}>
            {notReady ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900" data-testid="assistant-not-ready">
                <p className="font-semibold">The AI Agent is not set up yet.</p>
                <p className="mt-1">{isAdmin
                  ? 'Make an API key at aistudio.google.com/api-keys, add it in Hostinger under api.amzprints.com, Environment variables, as GEMINI_API_KEY, and restart the app. Never paste the key in a chat.'
                  : 'Ask an admin to set it up.'}</p>
              </div>
            ) : (
              <>
                <p className="erp-agent-bubble">
                  {isAdmin
                    ? `Assalam o Alaikum ${!user?.name || /admin/i.test(user.name) ? 'Abdullah' : user.name} sahab! Main aap ki assistant hoon. Order, invoice, stock, report, jo bhi kaam ho likhein, bolein ya tasveer dein, main foran kar doongi.`
                    : `Assalam o Alaikum${user?.name ? ` ${user.name}` : ''}! Main aap ki madad ke liye hoon. Order, stock, naya item ya koi sawal: likhein, bolein ya tasveer dein. Save aap ke check karne ke baad hi hota hai.`}
                </p>
                <div className="flex flex-col items-start gap-2">
                  {EXAMPLES.filter(({ module }) => canAccessModule(module)).map(({ text }) => (
                    <button key={text} type="button" onClick={() => setExample({ text })} className="erp-agent-chip">{text}</button>
                  ))}
                  {isAdmin && <button type="button" onClick={() => setExample({ text: 'Yaad rakho, offset printing: ' })} className="erp-agent-chip">Mujhe sikhayein: offset ke rate aur tareeqa</button>}
                </div>
                {isAdmin && <button type="button" onClick={() => setView('lessons')} className="flex min-h-[44px] items-center gap-2 self-start text-sm font-medium text-[#a73206] underline"><GraduationCap className="h-4 w-4" />What it has learned</button>}
              </>
            )}
          </Conversation>
          <Composer busy={!!chat.busy} disabled={notReady} example={example} onSent={onSent} />
        </>
      )}
    </section>
  );
}
