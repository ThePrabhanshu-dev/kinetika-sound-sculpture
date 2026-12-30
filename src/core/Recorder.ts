const MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export interface RecorderCallbacks {
  onStateChange: (recording: boolean, startedAt: number | null) => void;
  onError: (message: string) => void;
  onSaved: (filename: string) => void;
}

/** Captures the live WebGL canvas and the Web Audio master bus into one WebM. */
export class Recorder {
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private canvasStream: MediaStream | null = null;
  private mixedStream: MediaStream | null = null;
  private startedAt: number | null = null;
  private timer = 0;
  private stopping = false;
  private filename = 'kinetika-sculpture.webm';

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly getAudioStream: () => MediaStream | null,
    private readonly callbacks: RecorderCallbacks,
  ) {}

  isRecording(): boolean {
    return this.mediaRecorder !== null && this.mediaRecorder.state === 'recording';
  }

  getStartedAt(): number | null {
    return this.startedAt;
  }

  private pickMimeType(): string | null {
    if (typeof MediaRecorder === 'undefined') return null;
    for (const candidate of MIME_CANDIDATES) {
      try {
        if (MediaRecorder.isTypeSupported(candidate)) return candidate;
      } catch {
        /* keep probing */
      }
    }
    return null;
  }

  start(): boolean {
    if (this.isRecording()) return true;
    const mimeType = this.pickMimeType();
    if (!mimeType) {
      this.callbacks.onError('This browser cannot record WebM video. Try Chromium, Chrome or Edge.');
      return false;
    }
    const audioStream = this.getAudioStream();
    if (!audioStream) {
      this.callbacks.onError('Audio output is not ready. Enable AUDIO and try REC again.');
      return false;
    }
    try {
      if (typeof this.canvas.captureStream !== 'function') {
        this.callbacks.onError('Canvas capture is not supported in this browser.');
        return false;
      }
      this.canvasStream = this.canvas.captureStream(60);
      const tracks: MediaStreamTrack[] = [
        ...this.canvasStream.getVideoTracks(),
        ...audioStream.getAudioTracks(),
      ];
      this.mixedStream = new MediaStream(tracks);
      this.chunks = [];
      this.stopping = false;
      const recorder = new MediaRecorder(this.mixedStream, {
        mimeType,
        videoBitsPerSecond: 9_000_000,
        audioBitsPerSecond: 192_000,
      });
      this.mediaRecorder = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) this.chunks.push(event.data);
      };
      recorder.onerror = () => {
        this.callbacks.onError('The browser recorder stopped unexpectedly.');
        this.cleanup(false);
      };
      recorder.onstop = () => {
        const shouldSave = !this.stopping && this.chunks.length > 0;
        const blob = shouldSave ? new Blob(this.chunks, { type: mimeType.split(';')[0] ?? 'video/webm' }) : null;
        this.cleanup(false);
        if (shouldSave && blob) {
          this.download(blob);
          this.callbacks.onSaved(this.filename);
        }
      };
      recorder.start(500);
      this.startedAt = Date.now();
      this.callbacks.onStateChange(true, this.startedAt);
      window.clearInterval(this.timer);
      this.timer = window.setInterval(() => {
        if (this.startedAt !== null && Date.now() - this.startedAt > 300_000) {
          this.stopAndSave();
        }
      }, 1000);
      return true;
    } catch (error) {
      this.callbacks.onError(
        error instanceof Error ? `Recording could not start: ${error.message}` : 'Recording could not start.',
      );
      this.cleanup(false);
      return false;
    }
  }

  /** Stop and deliver the WebM. */
  stopAndSave(): void {
    const recorder = this.mediaRecorder;
    if (!recorder) return;
    this.stopping = false;
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      this.cleanup(false);
    }
  }

  private download(blob: Blob): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = this.filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  private cleanup(abort: boolean): void {
    window.clearInterval(this.timer);
    this.timer = 0;
    if (abort && this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.stopping = true;
      try {
        this.mediaRecorder.stop();
      } catch {
        /* noop */
      }
    }
    if (this.canvasStream) {
      this.canvasStream.getTracks().forEach((track) => track.stop());
      this.canvasStream = null;
    }
    this.mixedStream = null;
    this.mediaRecorder = null;
    this.chunks = [];
    this.startedAt = null;
    this.callbacks.onStateChange(false, null);
  }

  dispose(): void {
    const recorder = this.mediaRecorder;
    if (recorder && recorder.state !== 'inactive') {
      this.stopping = true;
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        /* noop */
      }
    }
    window.clearInterval(this.timer);
    this.timer = 0;
    if (this.canvasStream) this.canvasStream.getTracks().forEach((track) => track.stop());
    this.canvasStream = null;
    this.mixedStream = null;
    this.mediaRecorder = null;
    this.chunks = [];
    this.startedAt = null;
  }
}
