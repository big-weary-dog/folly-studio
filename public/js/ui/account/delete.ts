// What deleting an account says (spec/http "Your account", "People"): Account's Delete waits until its looks are
// counted, so its note can say how many go; People asks the question before deleting another's.
type Count = { all: number, shared: number };
/** The count: loading (null), the looks, or why they could not be counted. */
export type Counting = Count | { error: string } | null;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The confirm before an account and its looks go. */
export function deleteAccountQuestion(username: string, { all, shared }: Count) {
  const looks = all ? ` and ${all === 1 ? 'its look' : `its ${all} looks`}${shared
    ? ` (${shared} shared in the gallery)` : ''}` : '';
  return `Delete the account ${username}${looks}? This cannot be undone.`;
}

/** Whether Delete may be pressed, and what the form notes about the count. */
export function deleting(count: Counting) {
  if (!count) return { ready: false, note: 'Counting your looks…' };
  if ('error' in count) {
    return { ready: false, note: `Your looks could not be counted (${count.error}). Reload to try again.` };
  }
  return { ready: true,
    note: count.all ? `${plural(count.all, 'look')}${count.shared ? `, ${count.shared} shared` : ''}` : 'no looks' };
}
