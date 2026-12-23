// Motore della dettatura e gesto del pulsante: logica pura, senza React ne' DOM.

export type DictationPhase = 'starting' | 'listening' | 'finishing' | 'idle';

export interface DictationAdapter {
  /** UN segmento: risolve col testo finale quando il riconoscitore si chiude. */
  start(callbacks: { onPartial(text: string): void; onReady(): void }): Promise<string>;
  stop(): void;
  cancel(): void;
}

export interface DictationOptions {
  prefix: string;
  adapter: DictationAdapter;
  onText(text: string): void;
  onPhase(phase: DictationPhase): void;
  onError(message: string): void;
}

const RESTART_MS = 150;
const STOP_TIMEOUT_MS = 3000;
const LIMIT_MS = 120000;
const MAX_EMPTY = 3;

export function createDictation({ prefix, adapter, onText, onPhase, onError }: DictationOptions) {
  let active = false;
  let stopped = false;
  let phase: DictationPhase = 'idle';
  let closed: string[] = [];
  let partial = '';
  let shown = prefix;
  let heard = false;
  let empty = 0;
  // Identifica il segmento in corso: gli eventi degli altri sono ignorati.
  let segment: object | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | undefined;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  let limitTimer: ReturnType<typeof setTimeout> | undefined;

  const setPhase = (next: DictationPhase) => {
    if (next === phase) return;
    phase = next;
    onPhase(next);
  };
  const show = () => {
    const value = [prefix, ...closed, partial].filter(Boolean).join(' ');
    if (value === shown) return;
    shown = value;
    onText(value);
  };
  const commit = (text: string) => {
    const words = text.trim() || partial;
    partial = words;
    if (words) { heard = true; show(); closed.push(words); }
    partial = '';
    return words;
  };
  const end = (message?: string) => {
    active = false;
    segment = null;
    clearTimeout(restartTimer);
    clearTimeout(stopTimer);
    clearTimeout(limitTimer);
    if (message) onError(message);
    setPhase('idle');
  };

  const segmentClosed = (text: string, error?: unknown) => {
    segment = null;
    clearTimeout(stopTimer);
    const words = commit(text);
    const code = (error as { code?: string } | undefined)?.code;
    // CANCELLED: Android ha chiuso da se' (app in pausa), non e' un errore da mostrare.
    if (stopped || code === 'CANCELLED') return end();
    if (error !== undefined && code !== 'NO_SPEECH') {
      return end((error as Error)?.message || 'Microfono non disponibile.');
    }
    empty = words ? 0 : empty + 1;
    if (empty >= MAX_EMPTY) return end(heard ? undefined : 'Non ho sentito niente: riprova.');
    restartTimer = setTimeout(listen, RESTART_MS);
  };

  const listen = () => {
    restartTimer = undefined;
    const current = {};
    segment = current;
    partial = '';
    const live = () => segment === current;
    let result: Promise<string>;
    try {
      result = adapter.start({
        onPartial: (text) => {
          const words = text.trim();
          if (!live() || !words) return;
          partial = words;
          heard = true;
          show();
        },
        onReady: () => { if (live() && !stopped) setPhase('listening'); },
      });
    } catch (error) {
      result = Promise.reject(error);
    }
    result.then(
      (text) => { if (live()) segmentClosed(text); },
      (error) => { if (live()) segmentClosed('', error); },
    );
  };

  const stop = () => {
    if (!active || stopped) return;
    stopped = true;
    clearTimeout(limitTimer);
    setPhase('finishing');
    if (!segment) return end();
    stopTimer = setTimeout(() => {
      segment = null;
      adapter.cancel();
      commit('');
      end();
    }, STOP_TIMEOUT_MS);
    adapter.stop();
  };

  return {
    get active() { return active; },
    start() {
      if (active) return;
      active = true;
      stopped = false;
      closed = [];
      partial = '';
      shown = prefix;
      heard = false;
      empty = 0;
      limitTimer = setTimeout(stop, LIMIT_MS);
      setPhase('starting');
      listen();
    },
    stop,
    cancel() {
      if (!active) return;
      const running = segment !== null;
      segment = null;
      if (running) adapter.cancel();
      end();
    },
  };
}

export interface PressGestureOptions {
  isActive(): boolean;
  isStarting(): boolean;
  start(): void;
  stop(): void;
  holdMs?: number;
  /** Avvisa quando il tocco diventa (o smette di essere) una pressione lunga. */
  onHold?(holding: boolean): void;
}

export function createPressGesture({ isActive, isStarting, start, stop, holdMs = 350, onHold }: PressGestureOptions) {
  let pressed = false;
  let holding = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const setHolding = (next: boolean) => {
    if (next === holding) return;
    holding = next;
    onHold?.(next);
  };
  // Chiude la pressione in corso e dice se era lunga.
  const release = () => {
    const wasHolding = holding;
    pressed = false;
    clearTimeout(timer);
    setHolding(false);
    return wasHolding;
  };

  return {
    down() {
      release();
      if (isActive()) { stop(); return; }
      pressed = true;
      start();
      timer = setTimeout(() => setHolding(true), holdMs);
    },
    up() {
      if (!pressed) return;
      if (release()) stop();
    },
    cancel() {
      if (!pressed) return;
      // Durante l'avvio (finestra del permesso) resta acceso come dopo un tocco.
      const starting = isStarting();
      if (release() && !starting) stop();
    },
    key() {
      release();
      if (isActive()) stop();
      else start();
    },
  };
}
