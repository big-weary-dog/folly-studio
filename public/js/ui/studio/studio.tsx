// The Studio: groups tree · 3D view + transport · layer stack, module chain + params · code, timeline and look. This
// view holds the store (studio/store.ts) and the preview (preview.ts), opens the look (open-look.ts) and keeps unsaved
// edits from being lost; studio/layout.tsx lays the panels out.
import '../../../css/compose.css'; // before studio.css, which refines some of its rules
import '../../../css/studio.css';
import '../../../css/params.css';
import '../../../css/side.css';

import { useEffect, useState } from 'preact/hooks';

import { leaveGuard, setTitle, user, type ViewProps } from '../session.ts';
import { reportPage } from '../bug-report/bug-report.tsx';
import { studioReport } from '../bug-report/report-studio.ts';
import { createPreview } from './preview.ts';
import { StudioLayout } from './layout.tsx';
import { openLook } from './open-look.ts';
import { bindShortcuts } from './shortcuts.ts';
import { createStudio } from './store.ts';
import { createTimeline } from '../timeline/state.ts';
import { keepGuestWork } from './guest-work.ts';
import { showToTour } from '../tour/view.ts';

export function Studio({ params, query }: ViewProps) {
  const [ctx] = useState(() => {
    const st = createStudio(user.peek()), pv = createPreview(st);
    return { st, pv, tl: createTimeline(st, pv), els: {} as Record<'canvas' | 'viewer', HTMLElement> };
  });
  useEffect(() => {
    const { st, pv } = ctx;
    let alive = true;
    setTitle('Studio');
    const visitor = !user.peek();
    const isDirty = () => !visitor && st.dirty.peek();   // a visitor's work is kept here (guest-work.ts)
    leaveGuard.isDirty = isDirty;
    leaveGuard.discard = () => { st.saved.value = JSON.stringify(st.body.peek()); };
    const unreport = reportPage('studio', studioReport(st, pv, ctx.tl));
    const untour = showToTour(st), unkeep = visitor ? keepGuestWork(st) : () => {}, unbind = bindShortcuts(st, pv);
    void openLook(ctx, params.lookId, query, () => alive);
    return () => {
      alive = false;
      unreport();
      untour();
      unkeep();
      if (leaveGuard.isDirty === isDirty) { delete leaveGuard.isDirty; delete leaveGuard.discard; }
      unbind();
      pv.destroy();
      st.dispose();
    };
  }, []);
  return <StudioLayout {...ctx} />;
}
