// The look file, loaded on first use: the look as JSON (spec/looks "Look files").
import { download, slugify } from '../kit/format.ts';
import { fileText, lookFile } from '../gallery/look-file.ts';
import type { Studio } from './store.ts';

export function exportJson(st: Studio) {
  const look = st.body.peek();
  download(fileText(lookFile(look, st.server.peek())), `${slugify(look.title, 'folly-look')}.json`, 'application/json');
}
