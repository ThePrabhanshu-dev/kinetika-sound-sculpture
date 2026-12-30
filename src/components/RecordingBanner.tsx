import { useEffect, useState } from 'react';
import { useKinetikaStore } from '../hooks/useKinetika';

function formatElapsed(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Floating REC timer with a single STOP & SAVE action. */
export function RecordingBanner() {
  const isRecording = useKinetikaStore((state) => state.isRecording);
  const recordStartedAt = useKinetikaStore((state) => state.recordStartedAt);
  const toggleRecord = useKinetikaStore((state) => state.toggleRecord);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isRecording) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  if (!isRecording || recordStartedAt === null) return null;
  const elapsed = Math.max(0, Math.floor((now - recordStartedAt) / 1000));

  return (
    <div className="rec-banner" role="status" aria-live="polite">
      <span className="rec-dot" aria-hidden="true" />
      <span className="rec-label">REC</span>
      <span className="rec-time mono" aria-label={`Elapsed ${elapsed} seconds`}>{formatElapsed(elapsed)}</span>
      <span className="rec-divider" aria-hidden="true" />
      <button type="button" className="rec-stop" onClick={() => void toggleRecord()}>
        Stop &amp; save
      </button>
    </div>
  );
}
