# KINETIKA — Kinetic Sound Sculpture

A browser-native 3D kinetic sound sculpture. Rigid-body physics drives spheres through brass rails, tuned bars, chimes and membranes. Each collision synthesises sound with modal synthesis and DSP in the Web Audio API.

The app boots straight into **Equilibrium No. 01 — Brass Harmonic Cascade**. Audio stays muted until you click **AUDIO**.

## Stack

- Vite 6 + React 18 + TypeScript (strict, `noUncheckedIndexedAccess`)
- Three.js r170 with an imperative render loop and PBR studio lighting
- `@dimforge/rapier3d-compat` physics: CCD, contact force events, pure TypeScript fallback solver
- Web Audio modal synthesis bank with per-material modes, spatial panning and reverb
- Zustand store, URL seed links, JSON import/export, MediaRecorder A/V export

## Run locally

```bash
npm install
npm run dev        # http://127.0.0.1:5173/
npm run build      # typecheck + production build to dist/
npm run preview    # serve dist/ at http://127.0.0.1:4173/
npm run typecheck
npm run lint
```

Node 20 or newer is recommended.

## Presets

1. **Equilibrium No. 01 — Brass Harmonic Cascade** (C Pentatonic Major): two launchers, a brass helix and a nine-bar ladder into rubber drums.
2. **Pendulum Polyrhythm — Lydian Phasing**: compound pendulums that strike ceramic and glass chimes.
3. **Borosilicate Glass Garden — Hirajoshi Slow Field**: frosted slabs under lift fields and low gravity.
4. **Clockwork Escapement — Dorian Tower**: spinning pinwheel gates feed a sixteenth-note stream of spheres.
5. **Orbiting Funnel — Pentatonic Minor**: twin conical funnels and angled trampolines fire spheres at a chime ladder.
6. **Blank Studio Stage**: one emitter, one tuned bar, empty floor.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `1` / `2` / `3` / `4` | Camera: Orbit / Follow / Dolly / Plan |
| `Space` | Pause or resume the simulation |
| `D` | Drop a burst of spheres |
| `G` / `R` / `S` | Gizmo: move / rotate / scale the selected part |
| `M` | Toggle audio |
| `V` | Start or stop recording and save |
| `Ctrl/Cmd + D` | Duplicate the selected part |
| `Ctrl/Cmd + Z` | Undo |
| `Ctrl/Cmd + Shift + Z` | Redo |
| `Delete` / `Backspace` | Delete the selected part |
| `Esc` | Close drawer, cancel placement or deselect |

## Notes

- **Share** writes the whole sculpture seed into the URL hash. Opening that link restores the sculpture.
- **JSON** exports the current document and imports a saved one.
- **REC** records the canvas and audio (WebM) and saves the file when stopped.
- If WebAssembly is blocked, the app switches to an analytic TypeScript solver and says so in a toast.

## Deploy

Pushes to `main` build and deploy to GitHub Pages with `.github/workflows/deploy.yml`. The Vite `base` is `./`, so the build also works from any sub-path.

## License

MIT
