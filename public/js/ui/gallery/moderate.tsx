// Moderating the gallery (spec/http "Moderation"): a curator's Hide or Unhide on a card, and an account's Report this
// look, a note sent through the bug reports' form (SPEC "Bug reports") naming the look.
import { useState } from 'preact/hooks';

import { api } from '../../api.ts';
import type { Listed } from '../../../../shared/schemas/api.ts';
import { snapshot } from '../bug-report/bug-report.tsx';
import { ReportDialog } from '../bug-report/report-dialog.tsx';
import { openDialog } from '../kit/dialog.tsx';
import { titleOf } from '../kit/format.ts';
import { toast } from '../kit/toast.ts';

/** A curator's Hide (or Unhide) on a card; `changed(hidden)` once the server has it. */
export function Hide({ look, changed }: { look: Listed; changed: (hidden: boolean) => void }) {
  const [busy, setBusy] = useState(false), hide = !look.hidden;
  async function go() {
    setBusy(true);
    try {
      await api.updateLook(look.id, { hidden: hide });
      changed(hide);
      toast(hide ? `Hid “${titleOf(look)}” from the gallery.` : `“${titleOf(look)}” is back in the gallery.`,
        { kind: 'ok' });
    } catch (err) {
      toast.fail(err, `Not ${hide ? 'hidden' : 'unhidden'}: `);
    } finally {
      setBusy(false);
    }
  }
  return <button class="btn small ghost" type="button" disabled={busy} onClick={go}
    aria-label={`${hide ? 'Hide' : 'Unhide'} ${look.title}`}
    title={hide ? 'Take it out of the gallery for everyone but its owner and curators' : 'Let it back in the gallery'}>
    {hide ? 'Hide' : 'Unhide'}</button>;
}

/** Report this look: the form (a card offers it only to those who may report). */
export function ReportLook({ look }: { look: Listed }) {
  function open() {
    void openDialog({ title: `Report “${titleOf(look)}”`, className: 'report-dialog',
      body: (close) => <ReportDialog label="What is wrong with this look?" needsNote close={() => close()}
        placeholder="For example: it is offensive, it flashes, it copies someone's work"
        sentText="Sent. Thanks: an admin will look at it." send={async (note) => {
          const { sources, ...moment } = snapshot();
          await api.report({ ...moment, note, screenshot: null, sources: { ...sources,
            look: { id: look.id, title: look.title, owner: look.owner, ownerName: look.ownerName } } });
        }} /> });
  }
  return <button class="btn small ghost" type="button" aria-label={`Report ${look.title}`} onClick={open}>
    Report this look</button>;
}
