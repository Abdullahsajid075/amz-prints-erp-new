import React, { useState } from 'react';
import AgentFace from '@/components/modules/assistant/AgentFace';
import { askFromScreen } from '@/components/modules/assistant/assistantChat';
import { Button } from '@/components/ui/button';

/** Describes a job to the AI Agent, which works out the rate with this calculator. */
export default function AskAgent() {
  const [text, setText] = useState('');
  const send = (event) => {
    event.preventDefault();
    if (!text.trim()) return;
    askFromScreen(`Customer ka rate nikalo: ${text.trim()}`);
    setText('');
  };
  return (
    <form onSubmit={send} className="flex flex-col gap-3 rounded-2xl border border-orange-200 bg-[#FFF6ED] p-3 sm:flex-row sm:items-end" data-testid="calculator-ask">
      <AgentFace />
      <label className="min-w-0 flex-1 text-sm font-semibold text-gray-900">
        Job batayein, AI customer ka rate nikalegi
        <textarea dir="auto" rows={2} maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} placeholder="Jaise: 1000 letterhead, 8.5 x 11 inch, 80 gsm, 4 colour, one side" className="mt-1 block w-full rounded-lg border border-gray-300 bg-white p-2 text-base font-normal md:text-sm" data-testid="calculator-ask-text" />
      </label>
      <Button type="submit" className="min-h-[44px] bg-[#c84208] text-white hover:bg-[#a73206]" disabled={!text.trim()} data-testid="calculator-ask-send">Rate nikalein</Button>
    </form>
  );
}
