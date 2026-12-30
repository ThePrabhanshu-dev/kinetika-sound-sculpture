import { useRef } from 'react';
import { PART_LABEL } from './core/Constants';
import { useKeyboard } from './hooks/useKeyboard';
import { useKinetika, useKinetikaStore } from './hooks/useKinetika';
import { InspectorRail } from './components/InspectorRail';
import { PartPalette } from './components/PartPalette';
import { PresetDrawer } from './components/PresetDrawer';
import { RecordingBanner } from './components/RecordingBanner';
import { TelemetryStrip } from './components/TelemetryStrip';
import { TopBar } from './components/TopBar';
import { ResetIcon } from './components/Icons';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  useKinetika(canvasRef, stageRef);
  useKeyboard();

  const inspectorOpen = useKinetikaStore((state) => state.inspectorOpen);
  const presetDrawerOpen = useKinetikaStore((state) => state.presetDrawerOpen);
  const placementType = useKinetikaStore((state) => state.placementType);
  const engineStatus = useKinetikaStore((state) => state.engineStatus);
  const engineMode = useKinetikaStore((state) => state.engineMode);
  const engineReason = useKinetikaStore((state) => state.engineReason);
  const toast = useKinetikaStore((state) => state.toast);
  const contextLost = useKinetikaStore((state) => state.contextLost);

  return (
    <div className={`app ${inspectorOpen ? 'inspector-open' : ''}`} data-placement={placementType ?? 'none'}>
      <div ref={stageRef} className="stage" aria-label="Interactive 3D kinetic sound sculpture stage">
        <canvas ref={canvasRef} className="stage__canvas" aria-label="KINETIKA 3D studio stage" />
        <div className="stage__vignette" aria-hidden="true" />
      </div>
      <div className="grain" aria-hidden="true" />

      <TopBar />
      <PartPalette />
      <InspectorRail />

      {placementType ? (
        <div className="placement-hint" role="status">
          <span className="placement-hint__dot" aria-hidden="true" />
          <span>
            Placement armed · click the stage to set {PART_LABEL[placementType]}
          </span>
          <span className="placement-hint__esc">
            <span className="kbd">Esc</span> cancel
          </span>
        </div>
      ) : null}

      <RecordingBanner />
      <TelemetryStrip />
      {presetDrawerOpen ? <PresetDrawer /> : null}

      {engineStatus !== 'ready' ? (
        <div className="boot-overlay" data-state={engineStatus} role="status" aria-live="polite">
          <div className="boot-card">
            {engineStatus === 'error' ? (
              <>
                <span className="eyebrow">Stage recovery</span>
                <h1 className="boot-card__title">Engine did not start.</h1>
                <p className="boot-card__copy">
                  {engineReason || 'The 3D stage could not acquire WebGL or its rigid-body solver.'}
                </p>
                <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
                  <ResetIcon size={13} />
                  Retry engine
                </button>
              </>
            ) : (
              <>
                <span className="eyebrow">KINETIKA</span>
                <h1 className="boot-card__title">Calibrating the studio.</h1>
                <p className="boot-card__copy">Starting rigid-body solver, modal resonators and the lighting rig.</p>
                <div className="boot-bar" aria-hidden="true">
                  <span />
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}

      <div
        className="fallback-chip"
        data-visible={engineMode === 'fallback' ? 'true' : 'false'}
        title={engineReason || 'Custom TypeScript impulse solver'}
      >
        <span className="fallback-chip__dot" aria-hidden="true" />
        Fallback solver
      </div>

      {contextLost ? (
        <div className="boot-overlay" data-state="error" role="alert">
          <div className="boot-card">
            <span className="eyebrow">Graphics context stopped</span>
            <h1 className="boot-card__title">WebGL context was lost.</h1>
            <p className="boot-card__copy">Reload the page to rebuild the studio stage and its physics world.</p>
            <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
              Reload studio
            </button>
          </div>
        </div>
      ) : null}

      <div className="toast" role="status" aria-live="polite" data-visible={toast ? 'true' : 'false'}>
        {toast}
      </div>
    </div>
  );
}
