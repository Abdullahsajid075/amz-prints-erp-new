import { useEffect, useState } from 'react';

const isZero = (value) => value !== '' && value != null && Number(value) === 0;

/**
 * What a number box shows while someone types in it. The forms keep 0 for "nothing entered",
 * so a plain box puts the 0 back each time it is emptied and it ends up inside the new amount.
 * Here a 0 steps aside when the box is entered, and comes back if the box is left empty.
 */
export function useNumberDraft({ value, onChange, onFocus, onBlur, readOnly, placeholder }) {
  // `settled` is the form's value for this text, so a value set from elsewhere still shows.
  const [draft, setDraft] = useState(null);

  useEffect(() => {
    if (draft && !('settled' in draft)) setDraft({ ...draft, settled: value });
  }, [draft, value]);

  let shown = value;
  if (draft) {
    const same = draft.text === ''
      ? !('settled' in draft) || Object.is(draft.settled, value)
      : Number(draft.text) === Number(value);
    if (same) shown = draft.text;
  }

  return {
    value: shown,
    placeholder: placeholder ?? (draft?.text === '' && isZero(value) ? '0' : undefined),
    onFocus: (event) => {
      if (!readOnly && isZero(value)) setDraft({ text: '', settled: value });
      onFocus?.(event);
    },
    onChange: (event) => {
      setDraft({ text: event.target.value });
      onChange?.(event);
    },
    onBlur: (event) => {
      setDraft(null);
      onBlur?.(event);
    },
  };
}
