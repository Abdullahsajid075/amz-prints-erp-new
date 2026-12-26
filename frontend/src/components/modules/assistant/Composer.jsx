import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, ImagePlus, Loader2, Mic, Square, X } from 'lucide-react';
import { toast } from 'sonner';
import useDictation from '@/hooks/useDictation';
import { encodeProductImageFile } from '@/utils/productImage';
import { ask, stop } from './assistantChat';

const MAX_PICTURES = 3;
const LANGUAGES = { 'ur-PK': 'اردو', 'en-IN': 'English' };
const LANGUAGE_KEY = 'amz_erp_assistant_speech';
const savedLanguage = () => {
  try { return LANGUAGES[localStorage.getItem(LANGUAGE_KEY)] ? localStorage.getItem(LANGUAGE_KEY) : 'ur-PK'; } catch { return 'ur-PK'; }
};
const join = (...parts) => parts.map((part) => part.trim()).filter(Boolean).join(' ');

// What was typed but not sent survives closing the window.
let unsent = { text: '', pictures: [] };
export const forgetUnsent = () => { unsent = { text: '', pictures: [] }; };

/** The message box. It keeps its own text, so typing never redraws the conversation. */
export default function Composer({ busy, disabled, example, onSent }) {
  const [text, setText] = useState(unsent.text);
  const [pictures, setPictures] = useState(unsent.pictures);
  const [hearing, setHearing] = useState('');
  const [language, setLanguage] = useState(savedLanguage);
  const [reading, setReading] = useState(false);
  const filePicker = useRef(null);
  const box = useRef(null);
  const value = hearing ? join(text, hearing) : text;

  const dictation = useDictation({
    lang: language,
    onHearing: setHearing,
    onHeard: (heard) => { setHearing(''); setText((before) => join(before, heard)); },
    onProblem: (problem) => toast.error(problem),
  });

  useEffect(() => { unsent = { text, pictures }; }, [text, pictures]);
  useEffect(() => { if (example) { setText(example.text); box.current?.focus(); } }, [example]);
  useEffect(() => { if (window.matchMedia('(pointer: fine)').matches) box.current?.focus(); }, []);
  // The box grows with the text, up to its largest height.
  useLayoutEffect(() => {
    box.current.style.height = 'auto';
    box.current.style.height = `${box.current.scrollHeight}px`;
  }, [value]);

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

  const typed = (next) => {
    // Editing takes over the words heard so far; listening goes on after them.
    if (hearing) { setHearing(''); dictation.drop(true); }
    setText(next);
  };
  const canSend = !busy && !disabled && !reading && (value.trim() || pictures.length > 0);
  const send = () => {
    if (!canSend) return;
    dictation.drop();
    ask(value.trim(), pictures);
    setText('');
    setHearing('');
    setPictures([]);
    onSent();
  };
  const switchLanguage = () => {
    const next = language === 'ur-PK' ? 'en-IN' : 'ur-PK';
    setLanguage(next);
    try { localStorage.setItem(LANGUAGE_KEY, next); } catch { /* only for this visit */ }
    if (dictation.listening) { setText(value); setHearing(''); window.setTimeout(() => dictation.drop(true)); }
  };
  // Pressing a button must not take the focus, or a phone closes its keyboard.
  const keepFocus = (e) => e.preventDefault();

  return (
    <form className="erp-agent-composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
      {(pictures.length > 0 || reading) && (
        <div className="flex items-center gap-3 px-1 pb-2 pt-1">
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
        ref={box}
        dir="auto"
        rows={1}
        value={value}
        onChange={(e) => typed(e.target.value)}
        onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); addPictures(e.clipboardData.files); } }}
        onKeyDown={(e) => {
          // On a phone Enter makes a new line; the button sends.
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); }
        }}
        disabled={disabled}
        maxLength={8000}
        aria-label="Message"
        placeholder={dictation.listening ? 'Listening, speak now…' : 'Type or speak…'}
        data-testid="assistant-input"
      />
      <div className="flex items-center gap-1">
        <input ref={filePicker} type="file" accept="image/*" multiple hidden onChange={(e) => { addPictures([...e.target.files]); e.target.value = ''; }} data-testid="assistant-file" />
        <button type="button" className="erp-agent-icon" aria-label="Add a picture" title="Add a picture" disabled={disabled || pictures.length >= MAX_PICTURES} onClick={() => filePicker.current?.click()}><ImagePlus className="h-5 w-5" /></button>
        {dictation.supported && (
          <>
            <button type="button" className="erp-agent-icon" data-on={dictation.listening || undefined} aria-label={dictation.listening ? 'Stop listening' : 'Speak'} title={dictation.listening ? 'Stop listening' : 'Speak'} aria-pressed={dictation.listening} disabled={disabled} onPointerDown={keepFocus} onClick={dictation.listening ? dictation.stop : dictation.start} data-testid="assistant-mic">
              {dictation.listening ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-5 w-5" />}
            </button>
            <button type="button" className="h-10 rounded-full px-2.5 text-sm font-medium text-gray-700 hover:bg-orange-50" title="Language you speak in" aria-label={`Speaking in ${language === 'ur-PK' ? 'Urdu' : 'English'}. Press to change.`} disabled={disabled} onPointerDown={keepFocus} onClick={switchLanguage} data-testid="assistant-language">{LANGUAGES[language]}</button>
          </>
        )}
        {busy
          ? <button type="button" className="erp-agent-send" aria-label="Stop" title="Stop" onPointerDown={keepFocus} onClick={stop} data-testid="assistant-stop"><Square className="h-4 w-4 fill-current" /></button>
          : <button type="submit" className="erp-agent-send" aria-label="Send" disabled={!canSend} onPointerDown={keepFocus} data-testid="assistant-send"><ArrowUp className="h-5 w-5" /></button>}
      </div>
    </form>
  );
}
