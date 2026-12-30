import { getPreset } from '../core/Presets';
import { midiToName, SCALE_IDS, SCALES } from '../core/MusicTheory';
import type { CameraMode } from '../core/types';
import { useKinetikaStore } from '../hooks/useKinetika';
import {
  AudioOffIcon,
  AudioOnIcon,
  BurstIcon,
  ChevronDownIcon,
  PauseIcon,
  PlayIcon,
  RecordIcon,
  ResetIcon,
  ShareIcon,
} from './Icons';

const CAMERA_MODES: Array<{ id: CameraMode; label: string; key: string; title: string }> = [
  { id: 'orbit', label: 'Orbit', key: '1', title: 'Free inertial orbit' },
  { id: 'director_follow', label: 'Follow', key: '2', title: 'Director: follow lead sphere' },
  { id: 'director_orbit', label: 'Dolly', key: '3', title: 'Director: museum dolly orbit' },
  { id: 'top_down', label: 'Plan', key: '4', title: 'Steep plan view' },
];

function BrandMark() {
  return (
    <svg className="brand__mark" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="8.2" fill="none" stroke="#D4A95B" strokeWidth="1.25" />
      <path d="M11 2.8v16.4" stroke="rgba(234,230,223,0.45)" strokeWidth="1" />
      <path d="M2.8 11h16.4" stroke="rgba(234,230,223,0.2)" strokeWidth="1" />
      <circle cx="11" cy="11" r="2.4" fill="#EAE6DF" />
    </svg>
  );
}

export function TopBar() {
  const doc = useKinetikaStore((state) => state.doc);
  const activePresetId = useKinetikaStore((state) => state.activePresetId);
  const presetDrawerOpen = useKinetikaStore((state) => state.presetDrawerOpen);
  const isPlaying = useKinetikaStore((state) => state.isPlaying);
  const audioEnabled = useKinetikaStore((state) => state.audioEnabled);
  const isRecording = useKinetikaStore((state) => state.isRecording);
  const cameraMode = useKinetikaStore((state) => state.cameraMode);
  const engineStatus = useKinetikaStore((state) => state.engineStatus);

  const togglePlay = useKinetikaStore((state) => state.togglePlay);
  const resetSimulation = useKinetikaStore((state) => state.resetSimulation);
  const dropBurst = useKinetikaStore((state) => state.dropBurst);
  const setCameraMode = useKinetikaStore((state) => state.setCameraMode);
  const setSnap = useKinetikaStore((state) => state.setSnap);
  const toggleAudio = useKinetikaStore((state) => state.toggleAudio);
  const toggleRecord = useKinetikaStore((state) => state.toggleRecord);
  const togglePresetDrawer = useKinetikaStore((state) => state.togglePresetDrawer);
  const updateDocument = useKinetikaStore((state) => state.updateDocument);
  const share = useKinetikaStore((state) => state.share);
  const snapEnabled = useKinetikaStore((state) => state.snapEnabled);

  const activePreset = activePresetId ? getPreset(activePresetId) : null;

  const roots = Array.from({ length: 24 }, (_, index) => 48 + index);
  if (!roots.includes(doc.rootMidi)) {
    roots.push(doc.rootMidi);
    roots.sort((a, b) => a - b);
  }
  const ready = engineStatus === 'ready';

  return (
    <header className="topbar" aria-label="Studio transport and acoustic controls">
      <div className="topbar__scroll">
        <div className="brand" aria-label="KINETIKA — kinetic sound sculpture">
          <BrandMark />
          <div className="brand__text">
            <span className="brand__word">KINETIKA</span>
            <span className="brand__sub">Kinetic sound sculpture</span>
          </div>
        </div>
        <span className="tb-divider" aria-hidden="true" />

        <button
          type="button"
          className="preset-trigger"
          onClick={() => togglePresetDrawer()}
          aria-haspopup="dialog"
          aria-expanded={presetDrawerOpen}
          title="Open the curated sculpture index"
        >
          <span className="preset-trigger__num">{activePreset?.number ?? 'LNK'}</span>
          <span className="preset-trigger__name">{activePreset ? activePreset.name : doc.name}</span>
          <ChevronDownIcon size={12} />
        </button>
        <span className="tb-divider tb-divider--optional" aria-hidden="true" />

        <div className="tb-group" role="group" aria-label="Transport">
          <button
            type="button"
            className={`tb-btn tb-btn--primary ${isPlaying ? 'is-playing' : ''}`}
            onClick={togglePlay}
            aria-pressed={isPlaying}
            title="Play or pause the simulation (Space)"
          >
            {isPlaying ? <PauseIcon size={13} /> : <PlayIcon size={13} />}
            <span className="tb-label">{isPlaying ? 'Pause' : 'Play'}</span>
          </button>
          <button
            type="button"
            className="tb-btn"
            onClick={resetSimulation}
            title="Reset spheres and hinge phases"
          >
            <ResetIcon size={13} />
            <span className="tb-label tb-label--hide-sm">Reset</span>
          </button>
          <button
            type="button"
            className="tb-btn"
            onClick={dropBurst}
            title="Drop a burst from every active emitter (D)"
          >
            <BurstIcon size={13} />
            <span className="tb-label tb-label--hide-sm">Burst</span>
          </button>
        </div>

        <div className="tb-group tb-group--harmony" role="group" aria-label="Harmonic scale">
          <label className="tb-select">
            <span>Root</span>
            <select
              value={doc.rootMidi}
              onChange={(event) => updateDocument({ rootMidi: Number(event.target.value) })}
              aria-label="Harmonic root note"
              title="Harmonic root (MIDI)"
            >
              {roots.map((midi) => (
                <option key={midi} value={midi}>
                  {midiToName(midi)}
                </option>
              ))}
            </select>
          </label>
          <label className="tb-select tb-select--scale">
            <span>Scale</span>
            <select
              value={doc.scale}
              onChange={(event) =>
                updateDocument({ scale: event.target.value as (typeof SCALE_IDS)[number] })
              }
              aria-label="Harmonic scale"
              title="Harmonic scale"
            >
              {SCALE_IDS.map((id) => (
                <option key={id} value={id}>
                  {SCALES[id].label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="cam-seg" role="group" aria-label="Camera director mode">
          {CAMERA_MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              className={`cam-seg__btn ${cameraMode === mode.id ? 'is-active' : ''}`}
              onClick={() => setCameraMode(mode.id)}
              aria-pressed={cameraMode === mode.id}
              title={`${mode.title} · key ${mode.key}`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={`snap-chip ${snapEnabled ? 'is-on' : ''}`}
          onClick={() => setSnap(!snapEnabled)}
          aria-pressed={snapEnabled}
          title="Snap transforms to 0.25 m and 15°"
        >
          Snap 0.25
        </button>

        <span className="topbar__spacer" />

        <div className="topbar__actions" role="group" aria-label="Audio, recording and sharing">
          <button
            type="button"
            className={`tb-btn tb-btn--audio ${audioEnabled ? 'is-on' : ''}`}
            onClick={() => void toggleAudio()}
            aria-pressed={audioEnabled}
            disabled={!ready}
            title="Toggle modal synthesis output (M)"
            aria-label={audioEnabled ? 'Audio on. Toggle audio output' : 'Audio off. Toggle audio output'}
          >
            {audioEnabled ? <AudioOnIcon size={14} /> : <AudioOffIcon size={14} />}
            <span className="tb-label tb-label--hide-sm">Audio</span>
            <span className={`audio-dot ${audioEnabled ? 'is-on' : ''}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`tb-btn tb-btn--rec ${isRecording ? 'is-recording' : ''}`}
            onClick={() => void toggleRecord()}
            aria-pressed={isRecording}
            disabled={!ready}
            title={isRecording ? 'Stop and save the WebM (V)' : 'Record 60 fps canvas plus master audio (V)'}
            aria-label={isRecording ? 'Stop recording and save WebM' : 'Start recording canvas and audio'}
          >
            <RecordIcon size={13} />
            <span className="tb-label tb-label--hide-sm">{isRecording ? 'Stop' : 'Rec'}</span>
          </button>
          <button
            type="button"
            className="tb-btn"
            onClick={() => void share()}
            title="Copy a deterministic link containing this sculpture seed"
            aria-label="Copy sculpture share link"
          >
            <ShareIcon size={14} />
            <span className="tb-label tb-label--hide-sm">Share</span>
          </button>
        </div>
      </div>
    </header>
  );
}
