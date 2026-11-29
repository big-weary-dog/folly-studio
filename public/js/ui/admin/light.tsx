// The Light page, for admins (SPEC "Light and output", docs/LIGHT.md): how Studio draws the LEDs, calibrated so the
// previews show what the real lights show. Of the output transform only the gamma is edited here; the calibration
// never changes what the LEDs get. A player elsewhere takes the saved file, downloaded here.
import '../../../css/pages.css';

import { useState } from 'preact/hooks';

import { api } from '../../api.ts';
import { LIGHT, LIGHT_LIMITS, type Light, lightByte, lightOf } from '../../../../core/light.ts';
import { encode, shownLight } from '../../../../core/preview-light.ts';
import { cx, download } from '../kit/format.ts';
import { Field, Pending } from '../kit/field.tsx';
import { Scrub } from '../kit/scrub.tsx';
import { toast } from '../kit/toast.ts';
import { useAction, useLoad } from '../kit/load.ts';
import { useDraftGuard } from './draft-guard.ts';

const COLOURS = ['Red', 'Green', 'Blue'];
// The values the curve table shows: full, the usual dims, and the bottom where 8 bits run out.
const SAMPLES = [1, 0.75, 0.5, 0.25, 0.1, 0.06, 0.03];

export function LightPage() {
  const { data: saved, error, set: setSaved } = useLoad(() => api.light().then(lightOf));
  // The edits, null while there are none.
  const [edits, setEdits] = useState<Light | null>(null), { busy, run } = useAction();
  const draft = edits ?? saved, dirty = !!edits && JSON.stringify(edits) !== JSON.stringify(saved);
  useDraftGuard(dirty);
  if (!saved || !draft) {
    return <div class="page light-page"><h1 class="page-title">Light</h1>
      <Pending error={error} /></div>;
  }
  const set = (patch: Partial<Light>) => setEdits({ ...draft, ...patch });
  const save = () => run(async () => {
    setSaved(lightOf(await api.saveLight(draft)));
    setEdits(null);
    toast('Light settings saved.', { kind: 'ok' });
  });
  return (
    <div class="page light-page">
      <h1 class="page-title">Light</h1>
      <p class="lede">How Studio draws the LEDs. Calibrate it against the real lights (a photo of them beside the
        preview), so the previews show the colours that actually show up. Only the output gamma changes what the LEDs
        get.</p>
      <Calibrate draft={draft} set={set} />
      <Preview draft={draft} set={set} />
      <Output draft={draft} set={set} />
      <div class="models-actions">
        <button class="btn ghost" type="button" disabled={dirty || busy}
          onClick={() => download(`${JSON.stringify(saved, null, 2)}\n`,
          'light.json', 'application/json')}>Download light.json</button>
        <button class="btn ghost" type="button" disabled={busy}
          onClick={() => set({ gamma: LIGHT.gamma, calibration: LIGHT.calibration, preview: LIGHT.preview })}>
          Defaults</button>
        <button class="btn ghost" type="button" disabled={!dirty || busy}
          onClick={() => setEdits(null)}>Revert</button>
        <button class={cx('btn primary', busy && 'busy')} type="button" disabled={!dirty || busy} onClick={save}>
          Save</button>
      </div>
      {dirty && <p class="field-hint">Save or Revert your changes before downloading the saved settings.</p>}
    </div>);
}

/** What a value sends and how much light that is, white at full output: the curve, in numbers. */
function Curve({ light }: { light: Light }) {
  const byte = (v: number) => lightByte(v, light);
  return <table class="light-curve">
    <caption>A value's light on the LEDs (white, before balance), and on the previews' screen, calibrated</caption>
    <thead><tr><th scope="row">Value</th>{SAMPLES.map((v) => <th key={v}>{`${Math.round(v * 100)}%`}</th>)}</tr>
    </thead>
    <tbody><tr><th scope="row">Sends</th>{SAMPLES.map((v) => <td key={v}>{byte(v)}</td>)}</tr>
      <tr><th scope="row">Light</th>{SAMPLES.map((v) => <td key={v}>{`${(byte(v) / 2.55).toFixed(1)}%`}</td>)}</tr>
      <tr><th scope="row">On screen</th>{SAMPLES.map((v) => <td key={v}>
        {Math.round(255 * encode(shownLight(v, light)))}</td>)}</tr>
    </tbody></table>;
}

/** How the previews show the light: the same curve, then these, the same in Points and Playa. */
function Preview({ draft, set }: { draft: Light; set: (p: Partial<Light>) => void }) {
  const P = draft.preview, edit = (patch: Partial<Light['preview']>) => set({ preview: { ...P, ...patch } });
  const [e0, e1] = LIGHT_LIMITS.exposure;
  const share = (key: 'bloom' | 'highlight' | 'focus', label: string, hint: string) => <Field label={label}
    class="end" hint={<p class="field-hint">{hint}</p>}>{(id) => <Scrub id={id} min={0} max={100} step={1} unit="%"
      value={Math.round(P[key] * 100)} set={(v) => edit({ [key]: v / 100 })} />}</Field>;
  return <section class="models-panel" aria-label="The previews">
    <p class="field-hint">The previews show each LED's light as the output curve gives it, unrounded, calibrated, then
      these.</p>
    <Field label="Exposure" class="end" hint={<p class="field-hint">The screen light of full drive. 85 % keeps the
      brightest LED below Playa's shoulder, so every level shows in proportion; more is brighter, and compresses
      the top.</p>}>{(id) => <Scrub id={id} min={e0 * 100} max={e1 * 100} step={5} unit="%"
        value={Math.round(P.exposure * 100)} set={(v) => edit({ exposure: v / 100 })} />}</Field>
    {share('bloom', 'Bloom', 'Playa\'s glow round bright light, as a camera sees it. 0 is off: the LEDs\' own light '
      + 'alone.')}
    {share('highlight', 'Highlight dim', 'The light left on LEDs outside a hover highlight.')}
    {share('focus', 'Focus dim', 'The light left outside a layer\'s groups while you pick them: dim, still readable.')}
  </section>;
}

/** How the real LEDs look, so the previews draw them so: each colour's white, their response and saturation. */
function Calibrate({ draft, set }: { draft: Light; set: (p: Partial<Light>) => void }) {
  const C = draft.calibration;
  const edit = (patch: Partial<Light['calibration']>) => set({ calibration: { ...C, ...patch } });
  const L = LIGHT_LIMITS, pct = (v: number) => Math.round(v * 100);
  return <section class="models-panel" aria-label="Calibration">
    <p class="field-hint">How the real LEDs look against the swatches. 100 % everywhere draws them as the swatches.</p>
    {COLOURS.map((name, i) => <Field key={name} label={`${name} white`} class="end">{(id) => <Scrub id={id}
      min={L.white[0] * 100} max={L.white[1] * 100} step={1} unit="%" value={pct(C.white[i]!)}
      set={(v) => edit({ white: C.white.map((w, j) => (j === i ? v / 100 : w)) as Light['calibration']['white'] })} />}
    </Field>)}
    <Field label="Response" class="end" hint={<p class="field-hint">How the LEDs' light follows what they are sent:
      above 1 darker mid-tones and fades, below 1 brighter.</p>}>{(id) => <Scrub id={id} min={L.response[0]}
        max={L.response[1]} step={0.05} value={C.response} set={(response) => edit({ response })} />}</Field>
    <Field label="Saturation" class="end" hint={<p class="field-hint">How vivid their colours are against the screen's:
      LEDs' primaries run deeper than sRGB's.</p>}>{(id) => <Scrub id={id} min={L.saturation[0] * 100}
        max={L.saturation[1] * 100} step={5} unit="%" value={pct(C.saturation)}
        set={(v) => edit({ saturation: v / 100 })} />}</Field>
  </section>;
}

/** The output transform: what the LEDs get. The gamma is set here; the rest is shown, set by hand. */
function Output({ draft, set }: { draft: Light; set: (p: Partial<Light>) => void }) {
  const list = (v: number[]) => v.map((x) => `${Math.round(x * 100)} %`).join(', '), [g0, g1] = LIGHT_LIMITS.gamma;
  return <section class="models-panel" aria-label="The output">
    <Field label="Output gamma" class="end" hint={<p class="field-hint">What an export sends: value<sup>gamma</sup>.
      The default is 2.65; 1 sends the colours as they are, as FPP does. The previews draw it.</p>}>
      {(id) => <Scrub id={id} min={g0} max={g1} step={0.05} value={draft.gamma} set={(gamma) => set({ gamma })} />}
    </Field>
    <p class="field-hint">Set in <code>light.json</code> by hand: balance{` ${list(draft.balance)}`}, floor
      {` ${draft.floor}`}{draft.trims.length ? `, trims ${draft.trims
        .map((t) => `${t.tag} ${Math.round(t.level * 100)} %`).join(', ')}` : ''}.</p>
    <Curve light={draft} />
  </section>;
}
