import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Mic, RotateCcw, SendHorizontal, Sparkles, Square, SquarePen, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import useDictation from '@/hooks/useDictation';
import { assistantAPI } from '@/services/api';
import { canAccessModule, hasFullAccess } from '@/utils/permissions';
import { encodeProductImageFile } from '@/utils/productImage';
import AssistantCard from './AssistantCard';
import { ask, askAgain, openChatFor, startChat, useAssistantChat } from './assistantChat';

const MAX_PICTURES = 3;
const EXAMPLES = [
  { module: 'orders', text: 'Ali Traders ka order: 1000 visiting cards, delivery Monday' },
  { module: 'purchases', text: 'Yeh vendor ka bill hai, maal stock mein daal do' },
  { module: 'warehouse', text: 'Naya item add karo: A4 glossy paper, price 1,800' },
  { module: 'warehouse', text: 'Kaun se items khatam hone wale hain?' },
  { module: 'customers', text: 'Sab se zyada udhaar kis customer ka hai?' },
];

function Message({ item }) {
  if (item.card) return <AssistantCard item={item} />;
  if (item.from === 'user') {
    return (
      <div className="ml-auto max-w-[85%] space-y-2 rounded-2xl rounded-br-md bg-[#fff1e8] px-3.5 py-2.5 text-gray-900" data-testid="assistant-user-message">
        {item.pictures.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {item.pictures.map((src, index) => <img key={index} src={src} alt="Sent" className="max-h-48 rounded-lg object-contain" />)}
          </div>
        )}
        {item.text && <p dir="auto" className="whitespace-pre-wrap break-words">{item.text}</p>}
      </div>
    );
  }
  if (item.from === 'error') {
    return <p role="alert" className="max-w-[85%] rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800" data-testid="assistant-error">{item.text}</p>;
  }
  return <p dir="auto" className="max-w-[85%] whitespace-pre-wrap break-words text-gray-900" data-testid="assistant-reply">{item.text}</p>;
}

export default function Assistant() {
  const { user } = useAuth();
  const chat = useAssistantChat();
  const [status, setStatus] = useState(null);
  const [draft, setDraft] = useState('');
  const [pictures, setPictures] = useState([]);
  const [reading, setReading] = useState(false);
  const filePicker = useRef(null);
  const end = useRef(null);
  const beforeSpeech = useRef('');
  const userId = String(user?.id || '');

  const dictation = useDictation({
    onText: (heard) => setDraft([beforeSpeech.current, heard].filter(Boolean).join(' ')),
    onProblem: (problem) => toast.error(problem),
  });

  useEffect(() => { if (userId) openChatFor(userId); }, [userId]);
  useEffect(() => {
    assistantAPI.status().then((res) => setStatus(res.data)).catch(() => setStatus({ configured: true }));
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat.items, chat.busy]);

  const addPictures = async (files) => {
    const images = [...files].filter((file) => file.type.startsWith('image/'));
    if (!images.length) return;
    if (images.length + pictures.length > MAX_PICTURES) toast.message(`Up to ${MAX_PICTURES} pictures at a time`);
    setReading(true);
    try {
      const added = await Promise.all(images.slice(0, MAX_PICTURES - pictures.length).map(async (file) => (
        // Large enough to read handwriting, small enough to send.
        { file, src: await encodeProductImageFile(file, { maxEdge: 1568, maxChars: 700000, quality: 0.82 }) }
      )));
      setPictures((prev) => [...prev, ...added].slice(0, MAX_PICTURES));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setReading(false);
    }
  };

  const canSend = !chat.busy && !reading && (draft.trim() || pictures.length > 0);
  const send = () => {
    if (!canSend) return;
    dictation.stop();
    ask(draft.trim(), pictures);
    setDraft('');
    setPictures([]);
  };
  const newChat = () => {
    if (chat.items.some((item) => item.state === 'open') && !window.confirm('A card is not saved yet. Start a new chat anyway?')) return;
    startChat(userId);
  };
  const talk = () => {
    if (dictation.listening) { dictation.stop(); return; }
    beforeSpeech.current = draft.trim();
    dictation.start();
  };

  const notReady = status && !status.configured;
  const examples = EXAMPLES.filter((example) => canAccessModule(user, example.module));

  return (
    <div className="erp-assistant" data-testid="assistant-page">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-live="polite">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 px-1 py-3">
          {!chat.items.length && (
            <div className="space-y-4 py-4 sm:py-10">
              <Sparkles className="h-8 w-8 text-[#c84208]" />
              <div>
                <h2 className="font-display text-2xl font-bold text-ink">What should I do?</h2>
                <p className="mt-1 text-sm text-gray-600">Type, speak or add a picture. You check everything on a card before it is saved.</p>
              </div>
              {notReady ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900" data-testid="assistant-not-ready">
                  <p className="font-semibold">The assistant is not set up yet.</p>
                  <p className="mt-1">{hasFullAccess(user)
                    ? 'Make an API key at aistudio.google.com/api-keys, add it in Hostinger under api.amzprints.com, Environment variables, as GEMINI_API_KEY, and restart the app. Never paste the key in a chat.'
                    : 'Ask an admin to set it up.'}</p>
                </div>
              ) : (
                <div className="flex flex-col items-start gap-2">
                  {examples.map((example) => (
                    <button key={example.text} type="button" onClick={() => setDraft(example.text)} className="rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-left text-sm text-gray-800 hover:border-[#c84208] hover:bg-orange-50">{example.text}</button>
                  ))}
                </div>
              )}
            </div>
          )}
          {chat.items.map((item) => <Message key={item.key} item={item} />)}
          {chat.busy && <p className="flex items-center gap-2 text-sm text-gray-600" data-testid="assistant-busy"><Loader2 className="h-4 w-4 animate-spin" />Working on it…</p>}
          {chat.retry && !chat.busy && (
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={askAgain} data-testid="assistant-retry"><RotateCcw className="mr-1.5 h-4 w-4" />Try again</Button>
          )}
          <div ref={end} />
        </div>
      </div>

      <form className="mx-auto w-full max-w-3xl shrink-0 rounded-2xl border border-gray-300 bg-white p-2 focus-within:border-[#c84208]" onSubmit={(e) => { e.preventDefault(); send(); }}>
        {(pictures.length > 0 || reading) && (
          <div className="flex items-center gap-2 px-1 pb-2 pt-1">
            {pictures.map((picture, index) => (
              <div key={picture.src.slice(-40)} className="relative">
                <img src={picture.src} alt={`Picture ${index + 1}`} className="h-16 w-16 rounded-lg border object-cover" />
                <button type="button" aria-label={`Remove picture ${index + 1}`} onClick={() => setPictures((prev) => prev.filter((p) => p !== picture))} className="absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full bg-gray-900 text-white"><X className="h-4 w-4" /></button>
              </div>
            ))}
            {reading && <Loader2 className="h-5 w-5 animate-spin text-gray-500" aria-label="Reading the picture" />}
          </div>
        )}
        <textarea
          dir="auto"
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); addPictures(e.clipboardData.files); } }}
          onKeyDown={(e) => {
            // On a phone Enter makes a new line; the button sends.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); }
          }}
          disabled={!!notReady}
          maxLength={8000}
          aria-label="Message to the assistant"
          placeholder={dictation.listening ? 'Listening…' : 'Order, stock, new item or a question'}
          className="block max-h-40 w-full resize-none bg-transparent px-2 py-1 text-base outline-none disabled:opacity-60"
          data-testid="assistant-input"
        />
        <div className="flex items-center gap-1">
          <input ref={filePicker} type="file" accept="image/*" multiple hidden onChange={(e) => { addPictures(e.target.files); e.target.value = ''; }} data-testid="assistant-file" />
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-label="Add a picture" title="Add a picture" disabled={!!notReady || pictures.length >= MAX_PICTURES} onClick={() => filePicker.current?.click()}><ImagePlus className="h-5 w-5" /></Button>
          {dictation.supported && (
            <Button type="button" variant="ghost" size="icon" className={`h-11 w-11 ${dictation.listening ? 'bg-red-50 text-red-700' : ''}`} aria-label={dictation.listening ? 'Stop listening' : 'Speak'} title={dictation.listening ? 'Stop listening' : 'Speak'} aria-pressed={dictation.listening} disabled={!!notReady} onClick={talk} data-testid="assistant-mic">
              {dictation.listening ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-5 w-5" />}
            </Button>
          )}
          {chat.items.length > 0 && (
            <Button type="button" variant="ghost" className="h-11 px-3 text-sm" onClick={newChat} data-testid="assistant-new"><SquarePen className="mr-1.5 h-4 w-4" />New chat</Button>
          )}
          <Button type="submit" size="icon" className="ml-auto h-11 w-11 rounded-xl bg-[#c84208] text-white hover:bg-[#a73206]" aria-label="Send" disabled={!canSend || !!notReady} data-testid="assistant-send"><SendHorizontal className="h-5 w-5" /></Button>
        </div>
      </form>
    </div>
  );
}
