// The flash guard on every frame shown: the view dims, with a banner, while a large area flashes over the server's
// limit (flash-guard.ts) or the look's bake says it does, unless the check is off on this server. "Show it anyway"
// lasts the session; reduced motion keeps it dimmed.
import { effect, type ReadonlySignal, signal } from '@preact/signals';

import type { Light } from '../../../../core/light.ts';
import type { Rig } from '../../../../shared/schemas/rig.ts';
import { FlashGuard } from '../../flash-guard.ts';
import type { Viewer } from '../../viewer.ts';
import { flash } from '../session.ts';
import { flag } from '../kit/prefs.ts';
import type { Studio } from './store.ts';

const REDUCE = matchMedia('(prefers-reduced-motion: reduce)');
const DIM = 0.15;
const seenFlashing = new Set<string>();     // looks whose flashing someone chose to see, this page

export function createFlashDim(st: Studio, viewer: () => Viewer | null) {
  const dimmed = signal(false), flashing = signal(false);
  let guard: FlashGuard | null = null, guarded = false;
  const key = () => `studio.flash.${st.look.peek().id || 'new'}`;
  const seen = () => flag(key(), false, { session: true });
  // Reads no signal (only peeks), so the effect below that calls it follows only what it means to.
  function set(on: boolean) {
    const dim = on && (REDUCE.matches || !(seenFlashing.has(key()) || seen().get()));
    flashing.value = guarded = on;
    dimmed.value = dim;
    viewer()?.setOption('gain', dim ? DIM : 1);
  }
  return {
    dimmed, flashing,
    /** A frame about to show, at `now` (ms): dims or undims the view. */
    observe(rgb: Float32Array, now: number) {
      const checked = flash.peek()?.check !== false;
      const on = !!guard?.observe(rgb, now) || (checked && st.server.peek()?.bake?.analysis?.flicker?.ok === false
        && !st.dirty.peek());
      if (on !== guarded) set(on);
    },
    showAnyway() {
      seenFlashing.add(key());
      seen().set(true);   // storage off: this page only
      set(guarded);
    },
    /** The guard takes the server's limits and the light settings as they come; with the check off there (local
     * use), there is none. Returns its disposer. */
    follow(rig: Rig, light: ReadonlySignal<Light>) {
      return effect(() => {
        const f = flash.value;
        guard = f?.check === false ? null : new FlashGuard(rig, f, light.value);
        set(false);
      });
    },
  };
}
