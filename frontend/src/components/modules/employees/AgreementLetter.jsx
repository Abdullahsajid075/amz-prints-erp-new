import React from 'react';

/** The text of an agreement letter. A short numbered line, such as "3. Confidentiality", is a heading. */
export default function AgreementLetter({ text }) {
  return (
    <div className="space-y-2 text-[15px] leading-relaxed text-gray-900" data-testid="agreement-text">
      {String(text || '').split(/\n+/).filter((line) => line.trim()).map((line, index) => (
        /^\d+\.\s[^.]{1,60}$/.test(line.trim())
          ? <h2 key={index} className="pt-2 text-base font-bold">{line}</h2>
          : <p key={index} className="break-words">{line}</p>
      ))}
    </div>
  );
}
