import { useEffect } from 'react';
import { useKinetikaStore } from './useKinetika';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('button, a, input, textarea, select, [role="button"]') !== null;
}

/** Global keyboard map. Actions update the same store and engine as the UI controls. */
export function useKeyboard(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const store = useKinetikaStore.getState();
      const typing = isTypingTarget(event.target);

      if (event.key === 'Escape') {
        if (store.presetDrawerOpen) {
          store.togglePresetDrawer(false);
        } else if (store.placementType) {
          store.cancelPlacement();
        } else if (store.selectedPartId) {
          store.selectPart(null);
        } else if (store.inspectorOpen && window.innerWidth <= 960) {
          store.setInspectorOpen(false);
        }
        return;
      }
      if (typing) return;

      const modifier = event.ctrlKey || event.metaKey;
      if (modifier) {
        const key = event.key.toLowerCase();
        if (key === 'z') {
          event.preventDefault();
          if (event.shiftKey) store.redo();
          else store.undo();
        } else if (key === 'd') {
          event.preventDefault();
          store.duplicateSelected();
        }
        return;
      }
      if (event.altKey) return;

      if (event.code === 'Space') {
        if (isInteractiveTarget(event.target)) return;
        event.preventDefault();
        if (!event.repeat) store.togglePlay();
        return;
      }
      if (event.repeat) return;

      const cameraByCode: Record<string, 'orbit' | 'director_follow' | 'director_orbit' | 'top_down'> = {
        Digit1: 'orbit',
        Digit2: 'director_follow',
        Digit3: 'director_orbit',
        Digit4: 'top_down',
        Numpad1: 'orbit',
        Numpad2: 'director_follow',
        Numpad3: 'director_orbit',
        Numpad4: 'top_down',
      };
      const cameraMode = cameraByCode[event.code];
      if (cameraMode) {
        event.preventDefault();
        store.setCameraMode(cameraMode);
        return;
      }

      switch (event.key.toLowerCase()) {
        case 'd':
          event.preventDefault();
          store.dropBurst();
          break;
        case 'g':
          store.setGizmoMode('translate');
          break;
        case 'r':
          store.setGizmoMode('rotate');
          break;
        case 's':
          store.setGizmoMode('scale');
          break;
        case 'm':
          void store.toggleAudio();
          break;
        case 'v':
          void store.toggleRecord();
          break;
        case 'delete':
        case 'backspace':
          if (store.selectedPartId) {
            event.preventDefault();
            store.deleteSelected();
          }
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
