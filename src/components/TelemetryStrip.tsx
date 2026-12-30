import { MAX_VOICES } from '../core/Constants';
import { useKinetikaStore } from '../hooks/useKinetika';

function formatSimTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Bottom instrument readout, fed at 10 Hz by the studio telemetry snapshot. */
export function TelemetryStrip() {
  const telemetry = useKinetikaStore((state) => state.telemetry);
  const engineMode = useKinetikaStore((state) => state.engineMode);
  const isPlaying = useKinetikaStore((state) => state.isPlaying);

  const engineLabel =
    engineMode === 'rapier' ? 'Rapier3D · CCD' : engineMode === 'fallback' ? 'Analytic fallback' : 'Calibrating';
  const fpsLow = telemetry.fps < 30;
  const dbfs = telemetry.peakDbfs <= -89.5 ? '-∞' : telemetry.peakDbfs.toFixed(1);
  const hits = telemetry.collisionsPerSec >= 10 ? Math.round(telemetry.collisionsPerSec).toString() : telemetry.collisionsPerSec.toFixed(1);

  return (
    <footer className="telemetry" aria-label="Live engine telemetry">
      <span className={`telemetry__engine ${engineMode === 'fallback' ? 'is-fallback' : ''}`} title={`Physics engine: ${engineLabel}`}>
        <span className={`telemetry__dot ${isPlaying ? 'is-live' : 'is-paused'} ${engineMode === 'fallback' ? 'is-fallback' : ''}`} />
        <span className="telemetry__value telemetry__engine-name">{engineLabel}</span>
      </span>
      <span className="telemetry__item">
        <span className="telemetry__label">Spheres</span>
        <span className="telemetry__value">{telemetry.activeSpheres}/{telemetry.maxSpheres}</span>
      </span>
      <span className="telemetry__item">
        <span className="telemetry__label">Hits/s</span>
        <span className="telemetry__value">{hits}</span>
      </span>
      <span className="telemetry__item">
        <span className="telemetry__label">Voices</span>
        <span className="telemetry__value">{String(telemetry.activeVoices).padStart(2, '0')}/{MAX_VOICES}</span>
      </span>
      <span className="telemetry__item">
        <span className="telemetry__label">Peak</span>
        <span className="telemetry__value telemetry__value--signal">{dbfs} <span className="telemetry__unit">dBFS</span></span>
      </span>
      <span className="telemetry__item">
        <span className="telemetry__label">Impulse</span>
        <span className="telemetry__value">{telemetry.peakImpulseNs.toFixed(2)} <span className="telemetry__unit">N·s</span></span>
      </span>
      <span className="telemetry__item">
        <span className="telemetry__label">Step</span>
        <span className="telemetry__value">{telemetry.physicsStepMs.toFixed(2)} <span className="telemetry__unit">ms</span></span>
      </span>
      <span className="telemetry__item">
        <span className="telemetry__label">FPS</span>
        <span className={`telemetry__value ${fpsLow ? 'is-low' : ''}`}>{Math.round(telemetry.fps)}</span>
      </span>
      <span className="telemetry__item telemetry__item--last">
        <span className="telemetry__label">Sim</span>
        <span className="telemetry__value">{formatSimTime(telemetry.simTimeSec)}</span>
      </span>
    </footer>
  );
}
