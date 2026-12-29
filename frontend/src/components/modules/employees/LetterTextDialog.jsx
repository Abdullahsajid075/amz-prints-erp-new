import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { agreementsAPI } from '@/services/api';

const WORDS = ['name', 'cnic', 'designation', 'department', 'join_date', 'email', 'company', 'date'];

/** The agreement text for everyone who has not signed yet. */
export default function LetterTextDialog({ onClose }) {
  const [text, setText] = useState(null);
  const [standard, setStandard] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    agreementsAPI.letter()
      .then(({ data }) => { setText(data.text); setStandard(data.standardText); })
      .catch((err) => { toast.error(err.response?.data?.message || err.message); onClose(); });
    // Loaded once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await agreementsAPI.saveLetter(text);
      toast.success('Agreement letter saved');
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message);
      setSaving(false);
    }
  };

  if (text == null) return null;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Agreement letter</DialogTitle>
          <DialogDescription>Employees read and sign this text. Letters that are signed already do not change.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="letter-text">Text</Label>
            <Textarea id="letter-text" className="text-sm leading-relaxed" style={{ height: '48vh' }} value={text} onChange={(e) => setText(e.target.value)} required />
          </div>
          <p className="text-xs text-gray-700">These are filled in for each employee: {WORDS.map((word) => `{${word}}`).join(' ')}</p>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setText(standard)} disabled={text === standard}>Use the standard text</Button>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
