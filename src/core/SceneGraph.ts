import { MAX_HISTORY } from './Constants';
import { DEFAULT_DOCUMENT } from './Presets';
import { normalizeDocument } from './SeedCodec';
import type { SculptureDocument, SculpturePart } from './types';

export type DocumentListener = (next: SculptureDocument, previous: SculptureDocument) => void;

function cloneDoc(doc: SculptureDocument): SculptureDocument {
  return JSON.parse(JSON.stringify(doc)) as SculptureDocument;
}

export interface UpdateOptions {
  history?: boolean;
}

/**
 * Canonical sculpture document. Every edit, undo and redo passes through this
 * store, so the renderer, physics world, audio engine and UI always agree.
 */
export class SceneGraph {
  private doc: SculptureDocument;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private listeners = new Set<DocumentListener>();
  private historyListeners = new Set<() => void>();

  constructor(initial: SculptureDocument = DEFAULT_DOCUMENT) {
    this.doc = cloneDoc(initial);
  }

  getDocument(): SculptureDocument {
    return this.doc;
  }

  subscribe(listener: DocumentListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeHistory(listener: () => void): () => void {
    this.historyListeners.add(listener);
    return () => this.historyListeners.delete(listener);
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  private notifyHistory(): void {
    this.historyListeners.forEach((listener) => listener());
  }

  private commit(next: SculptureDocument, previous: SculptureDocument): void {
    this.doc = next;
    this.listeners.forEach((listener) => listener(next, previous));
    this.notifyHistory();
  }

  /** Save the current document before a continuous gesture such as a gizmo drag. */
  captureHistory(): void {
    this.undoStack.push(JSON.stringify(this.doc));
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack = [];
    this.notifyHistory();
  }

  private update(mutator: (draft: SculptureDocument) => void, history = true): boolean {
    const previous = this.doc;
    const draft = cloneDoc(previous);
    mutator(draft);
    const next = draft;
    if (history) {
      this.undoStack.push(JSON.stringify(previous));
      if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
      this.redoStack = [];
    }
    this.commit(next, previous);
    return true;
  }

  updateDocument(patch: Partial<Omit<SculptureDocument, 'version' | 'parts'>>, history = true): void {
    this.update((draft) => {
      Object.assign(draft, patch);
    }, history);
  }

  updatePart(id: string, patch: Partial<SculpturePart>, history = true): void {
    this.update((draft) => {
      const index = draft.parts.findIndex((part) => part.id === id);
      const current = draft.parts[index];
      if (index < 0 || !current) return;
      draft.parts[index] = { ...current, ...patch, id: current.id };
    }, history);
  }

  addPart(part: SculpturePart, history = true): void {
    this.update((draft) => {
      const used = new Set(draft.parts.map((entry) => entry.id));
      let id = part.id;
      let suffix = 2;
      while (used.has(id)) {
        id = `${part.id}-${suffix}`;
        suffix += 1;
      }
      draft.parts.push({ ...part, id });
    }, history);
  }

  removePart(id: string, history = true): void {
    this.update((draft) => {
      draft.parts = draft.parts.filter((part) => part.id !== id);
    }, history);
  }

  duplicatePart(id: string, newId: string, history = true): void {
    this.update((draft) => {
      const original = draft.parts.find((part) => part.id === id);
      if (!original) return;
      const copy: SculpturePart = {
        ...JSON.parse(JSON.stringify(original)),
        id: newId,
        label: original.label ? `${original.label} copy` : undefined,
        position: { x: original.position.x + 0.5, y: original.position.y + 0.35, z: original.position.z + 0.5 },
      } as SculpturePart;
      draft.parts.push(copy);
    }, history);
  }

  loadDocument(doc: SculptureDocument, resetHistory = true): void {
    const safe = normalizeDocument(doc) ?? cloneDoc(doc);
    const previous = this.doc;
    if (resetHistory) {
      this.undoStack = [];
      this.redoStack = [];
    } else {
      this.captureHistory();
    }
    this.doc = cloneDoc(safe);
    this.notifyHistory();
    this.listeners.forEach((listener) => listener(this.doc, previous));
  }

  resetToDocument(doc: SculptureDocument): void {
    this.loadDocument(doc, true);
  }

  undo(): boolean {
    const snapshot = this.undoStack.pop();
    if (!snapshot) return false;
    const previous = this.doc;
    this.redoStack.push(JSON.stringify(previous));
    if (this.redoStack.length > MAX_HISTORY) this.redoStack.shift();
    try {
      const restored = normalizeDocument(JSON.parse(snapshot) as unknown);
      if (!restored) return false;
      this.doc = restored;
    } catch {
      return false;
    }
    this.notifyHistory();
    this.listeners.forEach((listener) => listener(this.doc, previous));
    return true;
  }

  redo(): boolean {
    const snapshot = this.redoStack.pop();
    if (!snapshot) return false;
    const previous = this.doc;
    this.undoStack.push(JSON.stringify(previous));
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    try {
      const restored = normalizeDocument(JSON.parse(snapshot) as unknown);
      if (!restored) return false;
      this.doc = restored;
    } catch {
      return false;
    }
    this.notifyHistory();
    this.listeners.forEach((listener) => listener(this.doc, previous));
    return true;
  }
}

export const graph = new SceneGraph();
