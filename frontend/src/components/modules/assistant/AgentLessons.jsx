import React, { useEffect, useState } from 'react';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { assistantAPI } from '@/services/api';

const errorText = (err) => err.response?.data?.message || err.message;

/** Everything admins have taught the assistant, to correct or remove. New lessons are taught in the chat. */
export default function AgentLessons() {
  const [lessons, setLessons] = useState(null);
  const [problem, setProblem] = useState('');
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    assistantAPI.lessons().then(({ data }) => setLessons(data)).catch((err) => setProblem(errorText(err)));
  }, []);

  const change = async (body) => {
    setSaving(true);
    try {
      const { data } = await assistantAPI.changeLessons(body);
      setLessons(data);
      setEditing(null);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };
  const topics = [...new Set((lessons || []).map((lesson) => lesson.topic))].sort();

  return (
    <div className="erp-agent-scroll p-3" data-testid="assistant-lessons">
      <p className="mb-3 text-sm text-gray-600">Tell the AI Agent in the chat what to remember, or send a picture of a rate list. It uses this in every chat, for everyone who has it.</p>
      {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
      {!lessons && !problem && <Loader2 className="h-5 w-5 animate-spin text-gray-500" aria-label="Loading" />}
      {lessons?.length === 0 && <p className="text-sm text-gray-600">Nothing yet.</p>}
      {topics.map((topic) => (
        <section key={topic} className="mb-4">
          <h3 dir="auto" className="mb-1.5 font-semibold text-gray-900">{topic}</h3>
          <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
            {lessons.filter((lesson) => lesson.topic === topic).map((lesson) => (editing?.id === lesson.id ? (
              <li key={lesson.id} className="p-3">
                <textarea dir="auto" autoFocus rows={4} maxLength={1500} aria-label="Lesson" value={editing.text} onChange={(event) => setEditing({ ...editing, text: event.target.value })} className="w-full rounded-lg border border-gray-300 p-2 text-base md:text-sm" />
                <div className="mt-2 flex gap-2">
                  <Button type="button" className="bg-[#c84208] text-white hover:bg-[#a73206]" disabled={saving || !editing.text.trim()} onClick={() => change({ save: [editing] })}>{saving ? 'Saving…' : 'Save'}</Button>
                  <Button type="button" variant="outline" disabled={saving} onClick={() => setEditing(null)}>Cancel</Button>
                </div>
              </li>
            ) : (
              <li key={lesson.id} className="flex items-start gap-1 py-1.5 pl-3 pr-1">
                <p dir="auto" className="min-w-0 flex-1 whitespace-pre-line break-words py-1.5 text-sm text-gray-900">{lesson.text}</p>
                <button type="button" className="erp-agent-icon" aria-label={`Change: ${lesson.text}`} title="Change" disabled={saving} onClick={() => setEditing({ id: lesson.id, topic: lesson.topic, text: lesson.text })}><Pencil className="h-4 w-4" /></button>
                <button type="button" className="erp-agent-icon" aria-label={`Remove: ${lesson.text}`} title="Remove" disabled={saving} onClick={() => { if (window.confirm('Remove this? The AI Agent will no longer know it.')) change({ forget: [lesson.id] }); }}><Trash2 className="h-4 w-4" /></button>
              </li>
            )))}
          </ul>
        </section>
      ))}
    </div>
  );
}
