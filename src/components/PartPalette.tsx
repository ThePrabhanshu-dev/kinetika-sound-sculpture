import { PART_CATALOG } from '../core/Constants';
import type { PartType } from '../core/types';
import { useKinetikaStore } from '../hooks/useKinetika';

interface PaletteSection {
  title: string;
  types: PartType[];
}

const SECTIONS: PaletteSection[] = [
  { title: 'Launch', types: ['emitter'] },
  { title: 'Resonators', types: ['chime_bar', 'glass_plate', 'bumper_drum'] },
  { title: 'Kinetic', types: ['brass_rail', 'helical_ramp', 'pendulum_mallet', 'pinwheel_gate', 'spring_trampoline'] },
  { title: 'Field', types: ['funnel_vortex', 'magnetic_well', 'absorber_sink'] },
];

const CATALOG = new Map(PART_CATALOG.map((entry) => [entry.type, entry]));

/** Floating builder dock: all twelve kinetic and acoustic modules. */
export function PartPalette() {
  const placementType = useKinetikaStore((state) => state.placementType);
  const beginPlacement = useKinetikaStore((state) => state.beginPlacement);

  return (
    <aside className="palette" aria-label="Kinetic and acoustic module palette">
      <div className="palette__head">
        <span className="eyebrow">Modules</span>
        <span className="palette__count mono">12</span>
      </div>
      <div className="palette__list">
        {SECTIONS.map((section) => (
          <div key={section.title} className="palette__section" role="group" aria-label={section.title}>
            <div className="palette__group">{section.title}</div>
            {section.types.map((type) => {
              const entry = CATALOG.get(type);
              if (!entry) return null;
              const active = placementType === entry.type;
              return (
                <button
                  key={entry.type}
                  type="button"
                  className={`palette__item ${active ? 'is-active' : ''}`}
                  onClick={() => beginPlacement(entry.type)}
                  aria-pressed={active}
                  title={`${entry.label} — ${entry.description}`}
                >
                  <span className="palette__code">{entry.code}</span>
                  <span className="palette__label">{entry.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="palette__hint">
        Pick a module, then click the stage.
        <br />
        <span className="palette__hint-key">ESC</span> cancels placement.
      </div>
    </aside>
  );
}
