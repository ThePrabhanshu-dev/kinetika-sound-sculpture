import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import {
  clamp,
  emitterPeriod,
  MATERIAL_IDS,
  MATERIALS,
  PART_CATALOG,
  PART_LABEL,
} from '../core/Constants';
import { degreeToNote, pitchLengthFactor } from '../core/MusicTheory';
import type { DelaySubdivision, MaterialId, PartType, SculpturePart } from '../core/types';
import { useKinetikaStore } from '../hooks/useKinetika';
import {
  CloseIcon,
  DuplicateIcon,
  LockIcon,
  PanelRightIcon,
  TrashIcon,
  UnlockIcon,
} from './Icons';
import { OscilloscopeCanvas } from './OscilloscopeCanvas';

const PART_CODE = Object.fromEntries(PART_CATALOG.map((entry) => [entry.type, entry.code])) as Record<PartType, string>;
const EMITTER_SUBS: Array<{ value: 1 | 2 | 4 | 8; label: string }> = [
  { value: 1, label: '1/4' },
  { value: 2, label: '1/8' },
  { value: 4, label: '1/16' },
  { value: 8, label: '1/32' },
];
const DELAY_SUBS: DelaySubdivision[] = ['1/4', '1/8d', '1/8', '1/16'];

const fmtNum = (value: number, decimals = 2): string => String(Number(value.toFixed(decimals)));
const fmtSigned = (value: number, decimals = 1): string => `${value > 0 ? '+' : ''}${value.toFixed(decimals)}`;
const fmtPercent = (value: number): string => `${Math.round(clamp(value, 0, 1) * 100)}%`;
const degFromRad = (rad: number): number => Number(((rad * 180) / Math.PI).toFixed(1));
const radFromDeg = (deg: number): number => (deg * Math.PI) / 180;

interface RangeControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}

function RangeControl({ label, value, min, max, step, display, onChange }: RangeControlProps) {
  const pct = clamp(((value - min) / (max - min)) * 100, 0, 100);
  return (
    <label className="ctl">
      <span className="ctl__head">
        <span className="ctl__label">{label}</span>
        <span className="ctl__value">{display}</span>
      </span>
      <input
        className="range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--pct': `${pct}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
      />
    </label>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (value: number) => void;
}

function NumberField({ label, value, min, max, step, onCommit }: NumberFieldProps) {
  const [text, setText] = useState(() => fmtNum(value, 2));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(fmtNum(value, 2));
  }, [value, focused]);

  const commit = (): void => {
    const parsed = Number(text.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      const next = clamp(parsed, min, max);
      onCommit(next);
      setText(fmtNum(next, 2));
    } else {
      setText(fmtNum(value, 2));
    }
  };

  return (
    <label className="field">
      <span>{label}</span>
      <input
        className="num-input"
        type="number"
        inputMode="decimal"
        step={step}
        value={text}
        onFocus={() => setFocused(true)}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
        }}
        aria-label={label}
      />
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="toggle-row">
      <span className="ctl__label">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch ${checked ? 'is-on' : ''}`}
        onClick={() => onChange(!checked)}
      />
    </div>
  );
}

function Section({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section__head">
        <h3 className="section__title">{title}</h3>
        {meta ? <span className="section__meta mono">{meta}</span> : null}
      </div>
      {children}
    </section>
  );
}

function EmptyInspector() {
  const keys: Array<[string[], string]> = [
    [['Space'], 'Play or pause'],
    [['G', 'R', 'S'], 'Move · rotate · scale'],
    [['1', '–', '4'], 'Camera director'],
    [['M'], 'Audio output'],
    [['V'], 'Record video + audio'],
    [['Ctrl', 'Z'], 'Undo'],
    [['Del'], 'Remove selected part'],
    [['Esc'], 'Cancel placement or deselect'],
  ];
  return (
    <div className="inspector-empty">
      <div className="inspector-empty__code">NO PART SELECTED</div>
      <h3 className="inspector-empty__title">Pick a component on the stage.</h3>
      <p className="inspector-empty__copy">
        Click any rail, bar, plate or gate to expose its material, tuning and modal readout. Add new hardware from the
        module dock; each module arrives with a vermilion placement ghost and a 0.25 m snap grid.
      </p>
      <div className="inspector-empty__keys" aria-label="Keyboard shortcuts">
        {keys.map(([chips, description]) => (
          <div key={description} className="key-row">
            <span className="key-row__chips">
              {chips.map((chip) => (
                <span key={chip} className="kbd">
                  {chip}
                </span>
              ))}
            </span>
            <span>{description}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PartControls() {
  const doc = useKinetikaStore((state) => state.doc);
  const part = useKinetikaStore((state) => state.doc.parts.find((entry) => entry.id === state.selectedPartId) ?? null);
  const updatePart = useKinetikaStore((state) => state.updatePart);
  const duplicateSelected = useKinetikaStore((state) => state.duplicateSelected);
  const deleteSelected = useKinetikaStore((state) => state.deleteSelected);

  if (!part) return <EmptyInspector />;

  const spec = MATERIALS[part.material];
  const note = degreeToNote(doc.rootMidi, doc.scale, part.scaleDegree, part.octaveOffset);
  const barLength =
    part.type === 'chime_bar'
      ? 1.8 * pitchLengthFactor(doc.rootMidi, doc.scale, part.scaleDegree, part.octaveOffset) * part.scale.z
      : null;
  const update = (patch: Partial<SculpturePart>): void => updatePart(part.id, patch);
  const ratios = spec.modalRatios
    .map((ratio) => ratio.toFixed(3).replace(/0+$/, '').replace(/\.$/, ''))
    .join(' · ');

  const updateMaterial = (id: MaterialId): void => update({ material: id });

  return (
    <>
      <Section title="Selected part" meta={`${PART_CODE[part.type]} · ${part.type}`}>
        <div className="part-head">
          <span className="part-head__type">{PART_LABEL[part.type]}</span>
          <span className={`part-head__state ${part.locked ? 'is-locked' : ''}`}>{part.locked ? 'LOCKED' : 'LIVE'}</span>
        </div>
        <label className="sr-only" htmlFor="part-label-input">
          Part label
        </label>
        <input
          id="part-label-input"
          className="text-input"
          type="text"
          maxLength={48}
          value={part.label ?? ''}
          placeholder={PART_LABEL[part.type]}
          onChange={(event) => update({ label: event.target.value.length > 0 ? event.target.value : undefined })}
        />

        <div className="subhead">
          <span className="eyebrow">Material</span>
          <span className="subhead__note mono">{spec.descriptor}</span>
        </div>
        <div className="material-grid" role="group" aria-label="Acoustic material">
          {MATERIAL_IDS.map((id) => {
            const item = MATERIALS[id];
            return (
              <button
                key={id}
                type="button"
                className={`mat-btn ${part.material === id ? 'is-active' : ''}`}
                onClick={() => updateMaterial(id)}
                aria-pressed={part.material === id}
                title={`${item.label} — ${item.descriptor}`}
              >
                <span className="mat-swatch" style={{ background: item.signalColor }} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>
        <div className="acoustic-readout" aria-label="Live acoustic material constants">
          <div className="acoustic-readout__row">
            <span>RESTITUTION</span>
            <strong>{spec.restitution.toFixed(2)}</strong>
          </div>
          <div className="acoustic-readout__row">
            <span>FRICTION</span>
            <strong>{spec.friction.toFixed(2)}</strong>
          </div>
          <div className="acoustic-readout__row">
            <span>DENSITY PROXY</span>
            <strong>{spec.density} kg/m³</strong>
          </div>
          <div className="acoustic-readout__row">
            <span>EXCITER LOWPASS</span>
            <strong>{spec.brightnessHz} Hz</strong>
          </div>
          <div className="acoustic-readout__ratios" title={ratios}>
            MODAL {ratios} × f₀
          </div>
        </div>

        <div className="subhead">
          <span className="eyebrow">Tuning</span>
          <span className="subhead__note mono">{doc.scale.replace(/_/g, ' ').toUpperCase()}</span>
        </div>
        <div className="pitch-row">
          <div>
            <div className="eyebrow">Quantised pitch</div>
            <div className="note-badge">{note.name}</div>
          </div>
          <div className="note-meta">
            {note.frequency.toFixed(1)} Hz
            <br />
            DEGREE {note.degreeLabel} · OCT {fmtSigned(part.octaveOffset, 0)}
          </div>
        </div>
        <RangeControl
          label="Scale degree"
          value={part.scaleDegree}
          min={-7}
          max={14}
          step={1}
          display={note.degreeLabel}
          onChange={(value) => update({ scaleDegree: Math.round(value) })}
        />
        {barLength !== null ? (
          <div className="coupled-line mono">
            LENGTH COUPLED · {barLength.toFixed(2)} m · L ∝ 1/√f
          </div>
        ) : null}
        <RangeControl
          label="Octave offset"
          value={part.octaveOffset}
          min={-2}
          max={2}
          step={1}
          display={fmtSigned(part.octaveOffset, 0)}
          onChange={(value) => update({ octaveOffset: Math.round(value) })}
        />
        <RangeControl
          label="Part gain"
          value={part.gainDb}
          min={-24}
          max={6}
          step={0.5}
          display={fmtSigned(part.gainDb, 1) + ' dB'}
          onChange={(value) => update({ gainDb: Math.round(value * 2) / 2 })}
        />

        {part.type === 'emitter' ? <EmitterControls part={part} docBpm={doc.bpm} update={update} /> : null}
        {part.type === 'brass_rail' ? (
          <div className="param-block">
            <div className="eyebrow eyebrow--tight">Kinetic parameters</div>
            <RangeControl
              label="Arc angle"
              value={degFromRad(part.railArcAngle ?? 0.55)}
              min={-120}
              max={120}
              step={5}
              display={`${Math.round(degFromRad(part.railArcAngle ?? 0.55))}°`}
              onChange={(value) => update({ railArcAngle: radFromDeg(value) })}
            />
            <RangeControl
              label="Arc radius"
              value={part.railArcRadius ?? 5.8}
              min={1.5}
              max={8}
              step={0.1}
              display={`${(part.railArcRadius ?? 5.8).toFixed(1)} m`}
              onChange={(value) => update({ railArcRadius: Number(value.toFixed(2)) })}
            />
          </div>
        ) : null}
        {part.type === 'helical_ramp' ? (
          <div className="param-block">
            <div className="eyebrow eyebrow--tight">Kinetic parameters</div>
            <RangeControl
              label="Helix turns"
              value={part.helixTurns ?? 1.5}
              min={0.5}
              max={3}
              step={0.05}
              display={`${(part.helixTurns ?? 1.5).toFixed(2)} turns`}
              onChange={(value) => update({ helixTurns: Number(value.toFixed(2)) })}
            />
          </div>
        ) : null}
        {part.type === 'magnetic_well' ? (
          <div className="param-block">
            <div className="eyebrow eyebrow--tight">Field parameters</div>
            <RangeControl
              label="Well strength"
              value={part.wellStrength ?? 2.2}
              min={-8}
              max={8}
              step={0.1}
              display={`${fmtSigned(part.wellStrength ?? 2.2, 1)} ${(part.wellStrength ?? 2.2) >= 0 ? 'ATTRACT' : 'REPEL'}`}
              onChange={(value) => update({ wellStrength: Number(value.toFixed(2)) })}
            />
            <RangeControl
              label="Well radius"
              value={part.wellRadius ?? 3.4}
              min={0.8}
              max={9}
              step={0.1}
              display={`${(part.wellRadius ?? 3.4).toFixed(1)} m`}
              onChange={(value) => update({ wellRadius: Number(value.toFixed(2)) })}
            />
          </div>
        ) : null}
        {part.type === 'spring_trampoline' ? (
          <div className="param-block">
            <div className="eyebrow eyebrow--tight">Kinetic parameters</div>
            <RangeControl
              label="Trampoline force"
              value={part.trampolineForce ?? 8.2}
              min={0}
              max={20}
              step={0.2}
              display={`${(part.trampolineForce ?? 8.2).toFixed(1)} m/s`}
              onChange={(value) => update({ trampolineForce: Number(value.toFixed(2)) })}
            />
          </div>
        ) : null}
        {part.type === 'pendulum_mallet' ? (
          <div className="param-block">
            <div className="eyebrow eyebrow--tight">Kinetic parameters</div>
            <RangeControl
              label="Pendulum length"
              value={part.pendulumLength ?? 2.4}
              min={0.8}
              max={5.5}
              step={0.05}
              display={`${(part.pendulumLength ?? 2.4).toFixed(2)} m`}
              onChange={(value) => update({ pendulumLength: Number(value.toFixed(2)) })}
            />
          </div>
        ) : null}
      </Section>

      <Section title="Transform" meta="GIZMO + NUMERIC">
        <div className="eyebrow eyebrow--tight">Position · metres</div>
        <div className="field-row">
          <NumberField
            label="X"
            value={part.position.x}
            min={-40}
            max={40}
            step={0.25}
            onCommit={(value) => update({ position: { ...part.position, x: value } })}
          />
          <NumberField
            label="Y"
            value={part.position.y}
            min={-20}
            max={40}
            step={0.25}
            onCommit={(value) => update({ position: { ...part.position, y: value } })}
          />
          <NumberField
            label="Z"
            value={part.position.z}
            min={-40}
            max={40}
            step={0.25}
            onCommit={(value) => update({ position: { ...part.position, z: value } })}
          />
        </div>
        <div className="eyebrow eyebrow--tight">Rotation · degrees</div>
        <div className="field-row">
          <NumberField
            label="RX"
            value={degFromRad(part.rotation.x)}
            min={-360}
            max={360}
            step={15}
            onCommit={(value) => update({ rotation: { ...part.rotation, x: radFromDeg(value) } })}
          />
          <NumberField
            label="RY"
            value={degFromRad(part.rotation.y)}
            min={-360}
            max={360}
            step={15}
            onCommit={(value) => update({ rotation: { ...part.rotation, y: radFromDeg(value) } })}
          />
          <NumberField
            label="RZ"
            value={degFromRad(part.rotation.z)}
            min={-360}
            max={360}
            step={15}
            onCommit={(value) => update({ rotation: { ...part.rotation, z: radFromDeg(value) } })}
          />
        </div>
        <div className="btn-row">
          <button
            type="button"
            className={`btn ${part.locked ? 'is-active' : ''}`}
            onClick={() => update({ locked: !part.locked })}
            title={part.locked ? 'Unlock this part' : 'Lock this part against gizmo moves'}
          >
            {part.locked ? <LockIcon size={13} /> : <UnlockIcon size={13} />}
            {part.locked ? 'Locked' : 'Lock'}
          </button>
          <button type="button" className="btn" onClick={duplicateSelected} title="Duplicate selected part (Ctrl/⌘+D)">
            <DuplicateIcon size={13} />
            Duplicate
          </button>
          <button type="button" className="btn btn--danger" onClick={deleteSelected} title="Remove selected part (Delete)">
            <TrashIcon size={13} />
            Delete
          </button>
        </div>
      </Section>
    </>
  );
}

function EmitterControls({
  part,
  docBpm,
  update,
}: {
  part: SculpturePart;
  docBpm: number;
  update: (patch: Partial<SculpturePart>) => void;
}) {
  const bpm = part.emitterBpm ?? docBpm;
  const subdivision = part.emitterSubdivision ?? 2;
  const speed = part.emitterSpeed ?? 2.4;
  const spread = part.emitterSpread ?? 0.04;
  const radius = part.emitterSphereRadius ?? 0.14;
  const active = part.emitterActive !== false;

  return (
    <div className="param-block">
      <div className="eyebrow eyebrow--tight">Launcher parameters</div>
      <RangeControl
        label="Emitter BPM"
        value={bpm}
        min={20}
        max={240}
        step={1}
        display={`${Math.round(bpm)} BPM`}
        onChange={(value) => update({ emitterBpm: Math.round(value) })}
      />
      <div className="ctl">
        <span className="ctl__head">
          <span className="ctl__label">Subdivision</span>
          <span className="ctl__value">{emitterPeriod(bpm, subdivision).toFixed(3)} s / hit</span>
        </span>
        <div className="seg" role="group" aria-label="Emitter subdivision">
          {EMITTER_SUBS.map((item) => (
            <button
              key={item.value}
              type="button"
              className={`seg__btn ${subdivision === item.value ? 'is-active' : ''}`}
              onClick={() => update({ emitterSubdivision: item.value })}
              aria-pressed={subdivision === item.value}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <RangeControl
        label="Launch speed"
        value={speed}
        min={0.4}
        max={8}
        step={0.1}
        display={`${speed.toFixed(1)} m/s`}
        onChange={(value) => update({ emitterSpeed: Number(value.toFixed(2)) })}
      />
      <RangeControl
        label="Cone spread"
        value={spread}
        min={0}
        max={0.3}
        step={0.005}
        display={`${((spread * 180) / Math.PI).toFixed(1)}°`}
        onChange={(value) => update({ emitterSpread: Number(value.toFixed(3)) })}
      />
      <RangeControl
        label="Sphere radius"
        value={radius}
        min={0.1}
        max={0.36}
        step={0.01}
        display={`${radius.toFixed(2)} m`}
        onChange={(value) => update({ emitterSphereRadius: Number(value.toFixed(2)) })}
      />
      <label className="mini-field">
        <span className="ctl__label">Sphere material</span>
        <select
          className="mini-select"
          value={part.emitterSphereMat ?? 'steel'}
          onChange={(event) => update({ emitterSphereMat: event.target.value as MaterialId })}
          aria-label="Emitted sphere material"
        >
          {MATERIAL_IDS.map((id) => (
            <option key={id} value={id}>
              {MATERIALS[id].label}
            </option>
          ))}
        </select>
      </label>
      <Toggle label="Emitter active" checked={active} onChange={(value) => update({ emitterActive: value })} />
    </div>
  );
}

function GlobalControls() {
  const doc = useKinetikaStore((state) => state.doc);
  const maxSpheres = useKinetikaStore((state) => state.maxSpheres);
  const masterVolume = useKinetikaStore((state) => state.masterVolume);
  const shakeEnabled = useKinetikaStore((state) => state.shakeEnabled);
  const updateDocument = useKinetikaStore((state) => state.updateDocument);
  const setMaxSpheres = useKinetikaStore((state) => state.setMaxSpheres);
  const setMasterVolume = useKinetikaStore((state) => state.setMasterVolume);
  const setShakeEnabled = useKinetikaStore((state) => state.setShakeEnabled);

  return (
    <>
      <Section title="Time & gravity" meta="PHYSICS">
        <RangeControl
          label="Time scale"
          value={doc.timeScale}
          min={0.1}
          max={2}
          step={0.05}
          display={`${doc.timeScale.toFixed(2)}×`}
          onChange={(value) => updateDocument({ timeScale: Number(value.toFixed(2)) })}
        />
        <RangeControl
          label="Gravity"
          value={doc.gravityY}
          min={-20}
          max={-1.6}
          step={0.1}
          display={`${doc.gravityY.toFixed(2)} m/s²`}
          onChange={(value) => updateDocument({ gravityY: Number(value.toFixed(2)) })}
        />
        <RangeControl
          label="Tempo"
          value={doc.bpm}
          min={20}
          max={240}
          step={1}
          display={`${Math.round(doc.bpm)} BPM`}
          onChange={(value) => updateDocument({ bpm: Math.round(value) })}
        />
        <RangeControl
          label="Sphere limit"
          value={maxSpheres}
          min={30}
          max={240}
          step={5}
          display={`${maxSpheres} / 240`}
          onChange={(value) => setMaxSpheres(Math.round(value / 5) * 5)}
        />
        <div className="tech-note mono">120 Hz fixed step · max 6 substeps · CCD enabled on every sphere</div>
      </Section>

      <Section title="Acoustic space" meta="DSP MIX">
        <RangeControl
          label="Reverb mix"
          value={doc.reverbMix}
          min={0}
          max={1}
          step={0.01}
          display={fmtPercent(doc.reverbMix)}
          onChange={(value) => updateDocument({ reverbMix: Number(value.toFixed(2)) })}
        />
        <RangeControl
          label="Reverb decay"
          value={doc.reverbDecaySec}
          min={0.5}
          max={8}
          step={0.1}
          display={`${doc.reverbDecaySec.toFixed(1)} s`}
          onChange={(value) => updateDocument({ reverbDecaySec: Number(value.toFixed(2)) })}
        />
        <RangeControl
          label="Delay mix"
          value={doc.delayMix}
          min={0}
          max={0.7}
          step={0.01}
          display={fmtPercent(doc.delayMix / 0.7)}
          onChange={(value) => updateDocument({ delayMix: Number(value.toFixed(2)) })}
        />
        <div className="ctl">
          <span className="ctl__head">
            <span className="ctl__label">Delay subdivision</span>
            <span className="ctl__value">tempo-synced</span>
          </span>
          <div className="seg" role="group" aria-label="Delay subdivision">
            {DELAY_SUBS.map((item) => (
              <button
                key={item}
                type="button"
                className={`seg__btn ${doc.delaySubdivision === item ? 'is-active' : ''}`}
                onClick={() => updateDocument({ delaySubdivision: item })}
                aria-pressed={doc.delaySubdivision === item}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        <RangeControl
          label="Master volume"
          value={masterVolume}
          min={0}
          max={1}
          step={0.01}
          display={fmtPercent(masterVolume)}
          onChange={(value) => setMasterVolume(Number(value.toFixed(2)))}
        />
        <div className="tech-note mono">Modal bank 36 voices · velvet-noise convolution IR · limiter −6 dB</div>
      </Section>

      <Section title="Stage & camera" meta="STUDIO">
        <Toggle label="Camera impact nudge" checked={shakeEnabled} onChange={setShakeEnabled} />
        <div className="tech-note mono">
          DPR capped at 2.0 · PCF soft shadows 2048² · bloom threshold 0.88 · respects reduced motion
        </div>
      </Section>
    </>
  );
}

/** Collapsible right inspector rail (desktop) / bottom sheet (mobile). */
export function InspectorRail() {
  const inspectorOpen = useKinetikaStore((state) => state.inspectorOpen);
  const setInspectorOpen = useKinetikaStore((state) => state.setInspectorOpen);
  const selectedLabel = useKinetikaStore((state) => {
    const part = state.doc.parts.find((entry) => entry.id === state.selectedPartId);
    return part ? PART_LABEL[part.type] : 'Global mix';
  });

  return (
    <>
      <aside
        className={`inspector ${inspectorOpen ? 'is-open' : ''}`}
        aria-label="Inspector rail"
        aria-hidden={!inspectorOpen}
      >
        <div className="inspector__head">
          <div className="inspector__title">
            <span className="eyebrow">Inspector</span>
            <span className="inspector__sub">{selectedLabel}</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setInspectorOpen(false)}
            aria-label="Collapse inspector rail"
            title="Collapse inspector"
          >
            <CloseIcon size={15} />
          </button>
        </div>
        <div className="inspector__scroll">
          <div className="scope-block">
            <div className="scope-block__head">
              <span className="eyebrow">Signal monitor</span>
              <span className="scope-block__meta mono">MASTER · FFT 1024</span>
            </div>
            <OscilloscopeCanvas />
          </div>
          <PartControls />
          <GlobalControls />
          <div className="inspector__footer">
            KINETIKA · κινητική · REV 1.0
            <br />
            RAPIER3D 120 HZ FIXED STEP · MODAL SYNTHESIS
          </div>
        </div>
      </aside>
      {!inspectorOpen ? (
        <button
          type="button"
          className="inspector-tab"
          onClick={() => setInspectorOpen(true)}
          aria-label="Open inspector rail"
          title="Open inspector"
        >
          <PanelRightIcon size={14} />
          <span>Inspector</span>
        </button>
      ) : null}
    </>
  );
}
