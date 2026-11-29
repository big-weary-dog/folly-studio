// The one report form (SPEC "Bug reports"), for Report a problem and Report this look: a note (Enter is a new line),
// what `extra` adds, Send; it says how sending went and closes once sent.
import '../../../css/reports.css';

import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';

import { DialogActions } from '../kit/dialog.tsx';

type ReportDialogProps = {
  label: string; placeholder: string; close: () => void;
  /** Sends the note; a string it returns is said instead of `sentText`. */
  send: (note: string) => Promise<string | void>;
  /** What goes between the note and the buttons, given whether it is sending. */
  extra?: (busy: boolean) => ComponentChildren;
  sentText: string;
  /** Whether Send waits for a note. */
  needsNote?: boolean;
};

export function ReportDialog({ label, placeholder, close, send, extra, sentText, needsNote }: ReportDialogProps) {
  const [note, setNote] = useState(''), [status, setStatus] = useState(''), [busy, setBusy] = useState(false);
  const empty = needsNote && !note.trim();
  async function submit() {
    if (busy || empty) return;
    setBusy(true);
    setStatus('Sending…');
    try {
      setStatus((await send(note.trim())) || sentText);
      setTimeout(close, 1400);
    } catch (err) {
      setStatus(`Not sent: ${(err as Error).message}`);
      setBusy(false);
    }
  }
  return <form class="report-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
    <label class="report-label" for="report-note">{label}</label>
    <textarea id="report-note" class="report-note" rows={4} maxlength={4000} autofocus value={note} disabled={busy}
      placeholder={placeholder} onInput={(e) => setNote(e.currentTarget.value)} />
    {extra?.(busy)}
    <DialogActions ok="Send" cancel={close} disabled={busy || empty}>
      <span class="report-status" role="status">{status}</span></DialogActions>
  </form>;
}
