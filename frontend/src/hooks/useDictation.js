import { useCallback, useEffect, useRef, useState } from 'react';

const Recognition = typeof window === 'undefined' ? null : (window.SpeechRecognition || window.webkitSpeechRecognition);

const PROBLEMS = {
  'not-allowed': 'Allow the microphone for this site in the browser, then try again.',
  'service-not-allowed': 'Allow the microphone for this site in the browser, then try again.',
  'audio-capture': 'No microphone was found.',
  network: 'Speech needs an internet connection.',
  'language-not-supported': 'This browser cannot understand this language. Try the other one, or type.',
};

/**
 * Turns speech into text with the browser's own recogniser, sentence after sentence,
 * until stop() or a silence. onHearing gets the unfinished sentence, onHeard the finished one.
 */
export default function useDictation({ lang, onHearing, onHeard, onProblem }) {
  const [listening, setListening] = useState(false);
  const active = useRef(null);
  const wanted = useRef(false);
  const latest = useRef({});
  latest.current = { lang, onHearing, onHeard, onProblem };

  // One sentence per recogniser: phones repeat words when one keeps running.
  const listen = useCallback(() => {
    const recognition = new Recognition();
    let heard = '';
    recognition.lang = latest.current.lang;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      if (active.current !== recognition) return;
      heard = event.results[event.results.length - 1][0].transcript.trim();
      latest.current.onHearing(heard);
    };
    recognition.onerror = (event) => {
      if (event.error === 'aborted') return;
      wanted.current = false;
      if (PROBLEMS[event.error]) latest.current.onProblem(PROBLEMS[event.error]);
    };
    recognition.onend = () => {
      if (active.current !== recognition) return;
      active.current = null;
      if (heard) latest.current.onHeard(heard);
      if (wanted.current && heard) listen();
      else { wanted.current = false; setListening(false); }
    };
    active.current = recognition;
    try {
      recognition.start();
    } catch {
      recognition.onend();
    }
  }, []);

  const start = useCallback(() => {
    if (!Recognition || wanted.current) return;
    wanted.current = true;
    setListening(true);
    if (!active.current) listen();
  }, [listen]);

  /** Finishes the sentence being heard, then stops. */
  const stop = useCallback(() => {
    wanted.current = false;
    active.current?.stop();
  }, []);

  /** Forgets the sentence being heard. With keepOn it goes on listening for the next one. */
  const drop = useCallback((keepOn) => {
    const old = active.current;
    active.current = null;
    old?.abort();
    if (keepOn && wanted.current) listen();
    else { wanted.current = false; setListening(false); }
  }, [listen]);

  useEffect(() => () => { wanted.current = false; const old = active.current; active.current = null; old?.abort(); }, []);
  return { supported: !!Recognition, listening, start, stop, drop };
}
