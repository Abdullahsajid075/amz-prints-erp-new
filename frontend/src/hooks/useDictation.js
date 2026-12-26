import { useCallback, useEffect, useRef, useState } from 'react';

const Recognition = typeof window === 'undefined' ? null : (window.SpeechRecognition || window.webkitSpeechRecognition);

const PROBLEMS = {
  'not-allowed': 'Allow the microphone for this site in the browser, then try again.',
  'service-not-allowed': 'Allow the microphone for this site in the browser, then try again.',
  'audio-capture': 'No microphone was found.',
  network: 'Speech needs an internet connection.',
  'language-not-supported': 'This browser cannot understand Urdu speech. Type the message instead.',
};

/** Turns speech into text with the browser's own recogniser. onText gets everything heard since start. */
export default function useDictation({ lang = 'ur-PK', onText, onProblem }) {
  const [listening, setListening] = useState(false);
  const active = useRef(null);
  const handlers = useRef({});
  handlers.current = { onText, onProblem };

  const stop = useCallback(() => active.current?.stop(), []);
  const start = useCallback(() => {
    if (!Recognition || active.current) return;
    const recognition = new Recognition();
    recognition.lang = lang;
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onresult = (event) => handlers.current.onText([...event.results].map((result) => result[0].transcript).join(' ').trim());
    recognition.onerror = (event) => { if (PROBLEMS[event.error]) handlers.current.onProblem(PROBLEMS[event.error]); };
    recognition.onend = () => { active.current = null; setListening(false); };
    active.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      recognition.onend();
    }
  }, [lang]);

  useEffect(() => () => active.current?.abort(), []);
  return { supported: !!Recognition, listening, start, stop };
}
