// Temporary folders that remove themselves.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, onTestFinished } from 'vitest';

/** A new folder under the OS's temp dir, removed when the test (called in a test or beforeEach) or else the file or
 * describe block (called at its top level, not in beforeAll, whose hooks Vitest drops) is done. */
export function tmpDir(prefix) {
  const dir = mkdtempSync(path.join(tmpdir(), `${prefix}-`));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  try {
    onTestFinished(remove);
  } catch {
    afterAll(remove);    // outside a test
  }
  return dir;
}
