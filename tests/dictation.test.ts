import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDictation, createPressGesture, type DictationPhase } from '../src/lib/dictation';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const fail = (message: string, code?: string) => Object.assign(new Error(message), { code });

function setup(prefix = '') {
  const segments: Array<{
    onPartial(text: string): void;
    onReady(): void;
    resolve(text: string): void;
    reject(error: unknown): void;
  }> = [];
  const adapter = {
    start: vi.fn((callbacks: { onPartial(text: string): void; onReady(): void }) =>
      new Promise<string>((resolve, reject) => { segments.push({ ...callbacks, resolve, reject }); })),
    stop: vi.fn(),
    cancel: vi.fn(),
  };
  const texts: string[] = [];
  const phases: DictationPhase[] = [];
  const errors: string[] = [];
  const dictation = createDictation({
    prefix, adapter,
    onText: (t) => texts.push(t),
    onPhase: (p) => phases.push(p),
    onError: (e) => errors.push(e),
  });
  dictation.start();
  return { dictation, adapter, segments, texts, phases, errors, last: () => segments[segments.length - 1] };
}
const idles = (phases: DictationPhase[]) => phases.filter((p) => p === 'idle').length;

describe('createDictation', () => {
  it('unisce due frasi con pausa, senza doppioni e senza sfarfallio', async () => {
    const s = setup('pane');
    s.last().onReady();
    s.last().onPartial('due');
    s.last().onPartial('due uova');
    s.last().resolve('due uova');
    await tick(150);
    expect(s.segments).toHaveLength(2);
    s.last().onReady();
    s.last().onPartial('e latte');
    s.last().resolve('e latte');
    await tick();
    expect(s.texts).toEqual(['pane due', 'pane due uova', 'pane due uova e latte']);
    expect(s.phases).toEqual(['starting', 'listening']);
  });

  it('il finale corregge il parziale; il finale vuoto lo conserva', async () => {
    const s = setup();
    s.last().onPartial('due ova');
    s.last().resolve('due uova');
    await tick(150);
    s.last().onPartial('latte');
    s.last().resolve('');
    await tick();
    expect(s.texts[s.texts.length - 1]).toBe('due uova latte');
  });

  it('stop prima di onReady: nessun riavvio e nessun listening', async () => {
    const s = setup();
    s.dictation.stop();
    s.dictation.stop();
    s.last().onReady();
    s.last().resolve('');
    await tick(1000);
    expect(s.adapter.stop).toHaveBeenCalledTimes(1);
    expect(s.segments).toHaveLength(1);
    expect(s.phases).toEqual(['starting', 'finishing', 'idle']);
    expect(s.errors).toEqual([]);
    expect(s.dictation.active).toBe(false);
  });

  it('stop nella pausa di 150 ms finisce subito', async () => {
    const s = setup();
    s.last().resolve('mela');
    await tick(50);
    s.dictation.stop();
    expect(s.phases[s.phases.length - 1]).toBe('idle');
    await tick(1000);
    expect(s.segments).toHaveLength(1);
    expect(s.adapter.stop).not.toHaveBeenCalled();
  });

  it('stop senza risposta: cancel dopo 3 s tenendo il testo', async () => {
    const s = setup();
    s.last().onPartial('mela');
    s.dictation.stop();
    await tick(2999);
    expect(s.adapter.cancel).not.toHaveBeenCalled();
    await tick(1);
    expect(s.adapter.cancel).toHaveBeenCalledTimes(1);
    expect(s.texts).toEqual(['mela']);
    expect(idles(s.phases)).toBe(1);
  });

  it('cancel non emette piu nulla', async () => {
    const s = setup();
    s.dictation.cancel();
    s.dictation.cancel();
    s.last().onPartial('tardi');
    s.last().reject(fail('boom'));
    await tick(200000);
    expect(s.adapter.cancel).toHaveBeenCalledTimes(1);
    expect(s.texts).toEqual([]);
    expect(s.errors).toEqual([]);
    expect(s.phases).toEqual(['starting', 'idle']);
  });

  it('tre segmenti vuoti: avvisa e finisce', async () => {
    const s = setup();
    s.last().reject(fail('Non ho sentito niente', 'NO_SPEECH'));
    await tick(150);
    s.last().resolve('');
    await tick(150);
    s.last().resolve('');
    await tick(150);
    expect(s.segments).toHaveLength(3);
    expect(s.errors).toEqual(['Non ho sentito niente: riprova.']);
    expect(idles(s.phases)).toBe(1);
  });

  it('il testo azzera il conteggio e toglie l avviso finale', async () => {
    const s = setup();
    for (const text of ['', '', 'mela', '', '', '']) {
      s.last().resolve(text);
      await tick(150);
    }
    expect(s.segments).toHaveLength(6);
    expect(s.errors).toEqual([]);
    expect(idles(s.phases)).toBe(1);
  });

  it('errore dopo il testo: messaggio, testo conservato', async () => {
    const s = setup();
    s.last().onPartial('mela');
    s.last().reject(fail('Rete assente'));
    await tick(1000);
    expect(s.errors).toEqual(['Rete assente']);
    expect(s.texts).toEqual(['mela']);
    expect(s.segments).toHaveLength(1);
  });

  it('errore dopo stop: silenzio', async () => {
    const s = setup();
    s.dictation.stop();
    s.last().reject(fail('boom'));
    await tick();
    expect(s.errors).toEqual([]);
    expect(idles(s.phases)).toBe(1);
  });

  it('limite di 120 s: si ferma come stop', async () => {
    const s = setup();
    await tick(120000);
    expect(s.adapter.stop).toHaveBeenCalledTimes(1);
    s.last().resolve('mela');
    await tick();
    expect(s.phases).toEqual(['starting', 'finishing', 'idle']);
    expect(s.texts).toEqual(['mela']);
  });

  it('ignora gli eventi in ritardo di segmenti e sessioni chiuse', async () => {
    const s = setup();
    const first = s.last();
    first.resolve('uno');
    await tick(150);
    first.onPartial('vecchio');
    first.onReady();
    expect(s.texts).toEqual(['uno']);
    expect(s.phases).toEqual(['starting']);
    s.dictation.cancel();
    s.dictation.start();
    s.segments[1].onPartial('vecchio');
    s.segments[1].resolve('vecchio');
    await tick(1000);
    expect(s.texts).toEqual(['uno']);
    expect(s.segments).toHaveLength(3);
  });
});

describe('createPressGesture', () => {
  function gesture() {
    const state = { active: false, starting: false };
    const holds: boolean[] = [];
    const start = vi.fn(() => { state.active = true; state.starting = true; });
    const stop = vi.fn(() => { state.active = false; state.starting = false; });
    const g = createPressGesture({
      isActive: () => state.active, isStarting: () => state.starting,
      start, stop, onHold: (h) => holds.push(h),
    });
    return { g, state, start, stop, holds };
  }

  it('tocco resta acceso, ritocco ferma', async () => {
    const { g, start, stop } = gesture();
    g.down();
    await tick(100);
    g.up();
    await tick(1000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    g.down();
    g.up();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('pressione e rilascio', async () => {
    const { g, stop, holds } = gesture();
    g.down();
    await tick(350);
    expect(holds).toEqual([true]);
    g.up();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(holds).toEqual([true, false]);
  });

  it('pointercancel in avvio resta acceso', async () => {
    const { g, stop } = gesture();
    g.down();
    g.cancel();
    await tick(1000);
    g.up();
    expect(stop).not.toHaveBeenCalled();
    g.down();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('pointercancel in pressione gia in ascolto ferma', async () => {
    const { g, state, stop } = gesture();
    g.down();
    state.starting = false;
    await tick(400);
    g.cancel();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('tastiera: acceso e spento', () => {
    const { g, start, stop } = gesture();
    g.key();
    g.key();
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
