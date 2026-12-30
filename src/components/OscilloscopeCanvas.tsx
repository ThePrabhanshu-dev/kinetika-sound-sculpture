import { useEffect, useRef } from 'react';
import { clamp } from '../core/Constants';
import { getAudioAnalyser } from '../hooks/useKinetika';

/**
 * 60 fps hairline waveform and FFT bars from the master AnalyserNode.
 * With audio muted it draws a true silence baseline and a standby label.
 */
export function OscilloscopeCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let width = 1;
    let height = 1;
    let phase = 0;
    let active = false;
    const samples = new Float32Array(1024);
    const spectrum = new Uint8Array(512);

    const resize = (): void => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const draw = (): void => {
      raf = requestAnimationFrame(draw);
      phase += 1 / 60;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = 'rgba(6, 7, 9, 0.62)';
      ctx.fillRect(0, 0, width, height);

      const analyser = getAudioAnalyser();
      if (analyser) {
        analyser.getFloatTimeDomainData(samples);
        analyser.getByteFrequencyData(spectrum);
        active = true;
      } else {
        active = false;
      }

      // Architectural graticule.
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(234, 230, 223, 0.075)';
      ctx.beginPath();
      for (let i = 1; i < 4; i += 1) {
        const x = Math.round((width * i) / 4) + 0.5;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      const mid = Math.round(height * 0.44) + 0.5;
      ctx.moveTo(0, mid);
      ctx.lineTo(width, mid);
      for (let i = 1; i < 3; i += 1) {
        const y = Math.round((height * i) / 3) + 0.5;
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      const spectrumTop = height - 24;
      const spectrumMax = Math.max(8, height * 0.26);
      const waveformMid = height * 0.4;
      const waveformAmp = Math.max(8, height * 0.31);

      if (active) {
        // Mini spectrum in the lower register: bone white, low opacity.
        const bars = Math.max(32, Math.min(64, Math.floor(width / 6)));
        const gap = 1.4;
        const barWidth = Math.max(1, (width - gap * (bars + 1)) / bars);
        ctx.fillStyle = 'rgba(234, 230, 223, 0.26)';
        for (let i = 0; i < bars; i += 1) {
          const ratio = i / (bars - 1);
          const index = Math.min(spectrum.length - 1, Math.floor(Math.pow(ratio, 1.65) * spectrum.length * 0.72));
          const value = (spectrum[index] ?? 0) / 255;
          const barHeight = Math.max(1, value * spectrumMax);
          const x = gap + i * (barWidth + gap);
          ctx.fillRect(x, height - 1 - barHeight, barWidth, barHeight);
        }

        // Hairline waveform.
        let peak = 0;
        ctx.beginPath();
        for (let x = 0; x < width; x += 1) {
          const index = Math.min(samples.length - 1, Math.floor((x / width) * samples.length));
          const value = samples[index] ?? 0;
          const abs = Math.abs(value);
          if (abs > peak) peak = abs;
          const y = waveformMid - clamp(value, -1, 1) * waveformAmp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(234, 230, 223, 0.93)';
        ctx.lineWidth = 1.2;
        ctx.lineJoin = 'round';
        ctx.stroke();

        // Faint readhead glint travelling with the trace.
        const glintX = ((phase * 26) % (width + 24)) - 12;
        const glint = ctx.createLinearGradient(glintX - 12, 0, glintX + 12, 0);
        glint.addColorStop(0, 'rgba(234,230,223,0)');
        glint.addColorStop(0.5, 'rgba(234,230,223,0.14)');
        glint.addColorStop(1, 'rgba(234,230,223,0)');
        ctx.fillStyle = glint;
        ctx.fillRect(glintX - 12, 0, 24, spectrumTop);

        // Vermilion peak-clipping tick only when the actual signal reaches the rail.
        if (peak >= 0.982) {
          ctx.fillStyle = '#E04A2A';
          ctx.fillRect(width - 18, 3, 12, 2);
          ctx.font = '600 8px "JetBrains Mono", monospace';
          ctx.textAlign = 'right';
          ctx.fillText('CLIP', width - 22, 8.5);
        } else {
          ctx.fillStyle = 'rgba(234, 230, 223, 0.42)';
          ctx.fillRect(width - 9, 3, 1.5, 5);
        }
        ctx.fillStyle = 'rgba(234, 230, 223, 0.34)';
        ctx.font = '500 8px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('TIME', 6, 10);
        ctx.textAlign = 'right';
        ctx.fillText('FFT 1024', width - 6, height - 6);
      } else {
        // True silence: no synthetic waveform.
        ctx.strokeStyle = 'rgba(234, 230, 223, 0.4)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(6, Math.round(waveformMid) + 0.5);
        ctx.lineTo(width - 6, Math.round(waveformMid) + 0.5);
        ctx.stroke();
        ctx.fillStyle = 'rgba(234, 230, 223, 0.36)';
        ctx.font = '500 8px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('SIGNAL STANDBY', 7, 11);
        ctx.textAlign = 'right';
        ctx.fillText('AUDIO OFF', width - 7, height - 6);
        // A single bone reference tick, never the vermilion clip flag.
        ctx.fillStyle = 'rgba(234, 230, 223, 0.3)';
        ctx.fillRect(width - 9, 3, 1.5, 5);
      }
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="scope-canvas" aria-label="Live output waveform and spectrum" />;
}
