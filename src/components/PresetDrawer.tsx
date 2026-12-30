import { useEffect, useMemo, useRef, type ChangeEvent, type ReactNode } from 'react';
import { MATERIALS } from '../core/Constants';
import { pitchLengthFactor } from '../core/MusicTheory';
import { PRESETS } from '../core/Presets';
import type { PresetDefinition, SculpturePart } from '../core/types';
import { useKinetikaStore } from '../hooks/useKinetika';
import {
  ArrowUpRightIcon,
  CloseIcon,
  DownloadIcon,
  UploadIcon,
} from './Icons';

const XY_PRESETS = new Set(['pendulum', 'clockwork']);
const MATERIAL_SIGNAL: Record<string, string> = Object.fromEntries(
  Object.entries(MATERIALS).map(([id, spec]) => [id, spec.signalColor]),
);

interface Projected {
  x: number;
  y: number;
  part: SculpturePart;
  index: number;
}

function materialColor(part: SculpturePart): string {
  return MATERIAL_SIGNAL[part.material] ?? '#D4A95B';
}

/**
 * Architectural schematic of a preset, generated from its actual part list.
 * Plan projection (X/Z) for cascades; elevation (X/Y) for pendulum towers.
 */
function PresetPreview({ preset }: { preset: PresetDefinition }) {
  const doc = useMemo(() => preset.build(), [preset]);
  const xy = XY_PRESETS.has(preset.id);
  const width = 160;
  const height = 92;
  const pad = 11;

  const raw = doc.parts.map((part, index) => ({
    u: part.position.x,
    v: xy ? part.position.y : part.position.z,
    part,
    index,
  }));
  if (raw.length === 0) return <svg className="preset-preview" viewBox={`0 0 ${width} ${height}`} aria-hidden="true" />;
  const us = raw.map((entry) => entry.u);
  const vs = raw.map((entry) => entry.v);
  const minU = Math.min(...us) - 3.2;
  const maxU = Math.max(...us) + 3.2;
  const minV = Math.min(...vs) - (xy ? 2.2 : 3.2);
  const maxV = Math.max(...vs) + (xy ? 2.2 : 3.2);
  const scale = Math.min(Math.max(0.1, width - pad * 2) / Math.max(1, maxU - minU), Math.max(0.1, height - pad * 2) / Math.max(1, maxV - minV));
  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2;
  const tx = (u: number) => width / 2 + (u - cu) * scale;
  const ty = (v: number) => height / 2 + (v - cv) * scale * (xy ? -1 : 1);

  const projected: Projected[] = raw.map((entry) => ({ x: tx(entry.u), y: ty(entry.v), part: entry.part, index: entry.index }));

  const shapes: ReactNode[] = [];
  for (const { x, y, part, index } of projected) {
    const color = materialColor(part);
    const key = `${part.id}-${index}`;
    switch (part.type) {
      case 'emitter': {
        const angle = part.rotation.y;
        shapes.push(
          <g key={key}>
            <rect x={x - 2.8} y={y - 2.8} width={5.6} height={5.6} fill="#E04A2A" opacity={0.95} />
            <line
              x1={x}
              y1={y}
              x2={xy ? x + 1 : x - Math.sin(angle) * 8}
              y2={xy ? y + 6 : y - Math.cos(angle) * 8}
              stroke="#E04A2A"
              strokeWidth={1}
              opacity={0.7}
            />
          </g>,
        );
        break;
      }
      case 'chime_bar': {
        const length =
          1.8 *
          pitchLengthFactor(doc.rootMidi, doc.scale, part.scaleDegree, part.octaveOffset) *
          part.scale.z *
          scale;
        if (xy) {
          const horizontal = Math.abs(Math.sin(part.rotation.y)) > 0.5;
          if (horizontal) {
            const half = Math.min(20, length * 0.5);
            shapes.push(
              <line key={key} x1={x - half} y1={y} x2={x + half} y2={y} stroke={color} strokeWidth={2.3} />,
            );
          } else {
            shapes.push(
              <line key={key} x1={x - 2.4} y1={y} x2={x + 2.4} y2={y} stroke={color} strokeWidth={2.3} />,
            );
          }
        } else {
          const dx = Math.sin(part.rotation.y);
          const dz = Math.cos(part.rotation.y);
          const half = Math.max(2.2, Math.min(15, length * 0.5));
          shapes.push(
            <line
              key={key}
              x1={x - dx * half}
              y1={y - dz * half}
              x2={x + dx * half}
              y2={y + dz * half}
              stroke={color}
              strokeWidth={1.65}
              opacity={0.95}
            />,
          );
        }
        break;
      }
      case 'glass_plate': {
        const angle = xy ? (part.rotation.z * 180) / Math.PI : (part.rotation.y * 180) / Math.PI;
        shapes.push(
          <rect
            key={key}
            x={-9}
            y={-5}
            width={18}
            height={10}
            fill={color}
            fillOpacity={0.1}
            stroke={color}
            strokeWidth={1}
            transform={`translate(${x} ${y}) rotate(${angle.toFixed(1)})`}
          />,
        );
        break;
      }
      case 'brass_rail': {
        const angle = xy ? (-part.rotation.z * 180) / Math.PI : (part.rotation.y * 180) / Math.PI;
        shapes.push(
          <line
            key={key}
            x1={-9}
            y1={0}
            x2={9}
            y2={0}
            stroke={color}
            strokeWidth={1.5}
            transform={`translate(${x} ${y}) rotate(${angle.toFixed(1)})`}
          />,
        );
        break;
      }
      case 'helical_ramp': {
        shapes.push(
          <g key={key} fill="none" stroke={color}>
            <ellipse cx={x} cy={y} rx={9} ry={xy ? 6.5 : 8} strokeWidth={1.4} />
            <ellipse cx={x} cy={y} rx={5.4} ry={xy ? 4 : 4.8} strokeWidth={0.9} opacity={0.55} />
            <line x1={x - 9} y1={y} x2={x - 5.4} y2={y} strokeWidth={0.8} opacity={0.5} />
          </g>,
        );
        break;
      }
      case 'funnel_vortex': {
        if (xy) {
          const r = part.scale.x * 8.5;
          shapes.push(
            <g key={key} fill="none" stroke={color}>
              <path d={`M ${x - r} ${y - 4} L ${x - r * 0.28} ${y + 5} L ${x + r * 0.28} ${y + 5} L ${x + r} ${y - 4} Z`} strokeWidth={1.15} opacity={0.85} />
            </g>,
          );
        } else {
          const r = part.scale.x * 9;
          shapes.push(
            <g key={key} fill="none" stroke={color}>
              <ellipse cx={x} cy={y} rx={r} ry={r * 0.6} strokeWidth={1.3} />
              <ellipse cx={x} cy={y} rx={r * 0.28} ry={r * 0.17} strokeWidth={0.9} opacity={0.65} />
            </g>,
          );
        }
        break;
      }
      case 'pendulum_mallet': {
        const length = (part.pendulumLength ?? 2.4) * part.scale.y;
        if (xy) {
          const swing = 0.36;
          const bx = x + Math.sin(swing) * length * scale;
          const by = ty(part.position.y - Math.cos(swing) * length);
          shapes.push(
            <g key={key}>
              <line x1={x} y1={y} x2={bx} y2={by} stroke="rgba(234,230,223,0.45)" strokeWidth={0.9} />
              <circle cx={bx} cy={by} r={3.7} fill={color} fillOpacity={0.8} />
              <circle cx={x} cy={y} r={1.5} fill="rgba(234,230,223,0.7)" />
            </g>,
          );
        } else {
          shapes.push(
            <g key={key}>
              <circle cx={x} cy={y} r={4.2} fill={color} fillOpacity={0.75} />
              <circle cx={x} cy={y} r={1.2} fill="#0b0c0e" />
            </g>,
          );
        }
        break;
      }
      case 'pinwheel_gate': {
        shapes.push(
          <g key={key} stroke={color} strokeWidth={2.1}>
            <line x1={x - 5.5} y1={y - 5.5} x2={x + 5.5} y2={y + 5.5} />
            <line x1={x - 5.5} y1={y + 5.5} x2={x + 5.5} y2={y - 5.5} />
            <circle cx={x} cy={y} r={1.5} fill="#0b0c0e" strokeWidth={1} />
          </g>,
        );
        break;
      }
      case 'bumper_drum': {
        const r = 4.2 * Math.max(0.6, (part.scale.x + part.scale.z) / 2);
        shapes.push(
          <g key={key}>
            <circle cx={x} cy={y} r={r} fill={color} fillOpacity={0.24} stroke={color} strokeWidth={1.2} />
            <circle cx={x} cy={y} r={r * 0.42} fill="none" stroke={color} strokeWidth={0.7} opacity={0.6} />
          </g>,
        );
        break;
      }
      case 'magnetic_well': {
        shapes.push(
          <g key={key} fill="none" stroke={color} strokeDasharray="2 2">
            <circle cx={x} cy={y} r={5.2} strokeWidth={0.9} opacity={0.75} />
            <circle cx={x} cy={y} r={2.1} strokeWidth={1.2} />
          </g>,
        );
        break;
      }
      case 'spring_trampoline': {
        shapes.push(
          <g key={key} fill="none" stroke={color}>
            <rect x={x - 8} y={y - 4} width={16} height={8} strokeWidth={1.2} />
            <line x1={x - 7} y1={y + 5.5} x2={x + 7} y2={y + 5.5} strokeWidth={1.8} />
          </g>,
        );
        break;
      }
      case 'absorber_sink': {
        shapes.push(
          <g key={key} fill="none" stroke={color} strokeWidth={1}>
            <path d={`M ${x - 9} ${y - 3} v 5 h 18 v -5`} />
            <line x1={x - 10} y1={y + 2.5} x2={x + 10} y2={y + 2.5} />
          </g>,
        );
        break;
      }
      default:
        break;
    }
  }

  return (
    <svg
      className="preset-preview"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${preset.name} schematic preview`}
    >
      <rect width={width} height={height} fill="#0b0c0e" />
      <g stroke="rgba(234,230,223,0.065)" strokeWidth="1">
        {[40, 80, 120].map((gx) => (
          <line key={`vx-${gx}`} x1={gx} y1="0" x2={gx} y2={height} />
        ))}
        {[23, 46, 69].map((gy) => (
          <line key={`hy-${gy}`} x1="0" y1={gy} x2={width} y2={gy} />
        ))}
      </g>
      <g stroke="rgba(234,230,223,0.3)" strokeWidth="1">
        <path d="M6 6h5M6 6v5M154 86h-5M154 86v-5" fill="none" />
      </g>
      {xy ? (
        <line x1="8" y1="ty(0)" x2="152" y2="ty(0)" stroke="rgba(234,230,223,0.2)" strokeWidth="1" strokeDasharray="2 3" />
      ) : null}
      {shapes}
    </svg>
  );
}

/** Catalogue drawer for loading, exporting and importing sculptures. */
export function PresetDrawer() {
  const activePresetId = useKinetikaStore((state) => state.activePresetId);
  const docName = useKinetikaStore((state) => state.doc.name);
  const selectPreset = useKinetikaStore((state) => state.selectPreset);
  const togglePresetDrawer = useKinetikaStore((state) => state.togglePresetDrawer);
  const exportJSON = useKinetikaStore((state) => state.exportJSON);
  const importJSON = useKinetikaStore((state) => state.importJSON);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') togglePresetDrawer(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePresetDrawer]);

  const close = (): void => togglePresetDrawer(false);
  const onFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await importJSON(file);
  };

  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section className="preset-drawer" role="dialog" aria-modal="true" aria-labelledby="preset-drawer-title">
        <header className="preset-drawer__head">
          <div>
            <span className="eyebrow">Sculpture index · 06 machines</span>
            <h2 id="preset-drawer-title" className="preset-drawer__title">
              Curated kinetic sculptures
            </h2>
          </div>
          <button type="button" className="icon-btn" onClick={close} aria-label="Close sculpture index" title="Close (Esc)">
            <CloseIcon size={16} />
          </button>
        </header>

        <div className="preset-grid">
          {PRESETS.map((preset) => {
            const current = activePresetId === preset.id || (activePresetId === null && docName.startsWith(preset.name));
            return (
              <button
                key={preset.id}
                type="button"
                className={`preset-card ${current ? 'is-current' : ''}`}
                onClick={() => selectPreset(preset.id)}
                aria-current={current ? 'true' : undefined}
                aria-label={`Load ${preset.number} ${preset.name}: ${preset.subtitle}`}
              >
                <div className="preset-card__top">
                  <PresetPreview preset={preset} />
                  <div className="preset-card__meta">
                    <span className="preset-card__num">{preset.number}</span>
                    <div className="preset-card__name">{preset.name}</div>
                    <div className="preset-card__sub">{preset.subtitle}</div>
                  </div>
                </div>
                <p className="preset-card__desc">{preset.description}</p>
                <div className="preset-card__foot">
                  <span className="preset-card__key">{preset.key}</span>
                  <span className="preset-card__cta">
                    {current ? 'Reload' : 'Load machine'}
                    <ArrowUpRightIcon size={12} />
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <footer className="preset-drawer__foot">
          <div className="preset-drawer__io">
            <button type="button" className="btn" onClick={exportJSON} title="Download this sculpture as JSON">
              <DownloadIcon size={13} />
              Export JSON
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => fileRef.current?.click()}
              title="Load a sculpture JSON file from disk"
            >
              <UploadIcon size={13} />
              Import JSON
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={(event) => void onFile(event)}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
          </div>
          <span className="preset-drawer__hint">Deterministic seed · JSON round-trip · Esc to close</span>
        </footer>
      </section>
    </div>
  );
}
