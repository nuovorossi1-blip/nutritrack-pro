import { useAndroidBack } from '../native/navigation';
import { ArrowUp, Loader2, Mic, Square, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import { isAndroidApp, SpeechInput } from '../native/android';
import { DENIED_HELP } from '../lib/permissions';
import { createDictation, createPressGesture, type DictationAdapter, type DictationPhase } from '../lib/dictation';

type SpeechResult = { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> };
interface BrowserRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onstart: () => void;
  onresult: (event: SpeechResult) => void;
  onend: () => void;
  onerror: (event: { error: string }) => void;
  start(): void;
  stop(): void;
  abort(): void;
}

const speechError = (message: string, code?: string) => Object.assign(new Error(message), { code });

// Un adattatore per sessione; ogni start() e' un segmento.
function androidAdapter(): DictationAdapter {
  let ready = false;
  type Segment = { halted: boolean; started: boolean };
  let segment: Segment = { halted: false, started: false };
  return {
    async start({ onPartial, onReady }) {
      const current: Segment = { halted: false, started: false };
      segment = current;
      const listeners: PluginListenerHandle[] = [];
      try {
        if (!ready) {
          const capabilities = await SpeechInput.getCapabilities().catch(() => {
            throw new Error('Aggiorna NutriTrack per usare il nuovo microfono.');
          });
          if (current.halted) return '';
          if (!capabilities.inline || !capabilities.available) throw new Error('Attiva il servizio vocale nelle impostazioni del telefono.');
          ready = true;
        }
        listeners.push(await SpeechInput.addListener('text', ({ text }) => onPartial(text)));
        listeners.push(await SpeechInput.addListener('state', ({ listening }) => { if (listening) onReady(); }));
        if (current.halted) return '';
        current.started = true;
        return (await SpeechInput.start()).text;
      } catch (error) {
        const { code, message } = error as { code?: string; message?: string };
        if (code === 'CANCELLED' && current.halted) return '';
        const text = message || 'Microfono non disponibile.';
        throw speechError(text, text.startsWith('Non ho sentito niente') ? 'NO_SPEECH' : code);
      } finally {
        await Promise.all(listeners.map((listener) => listener.remove().catch(() => {})));
      }
    },
    stop() {
      segment.halted = true;
      if (segment.started) void SpeechInput.stop().catch(() => { void SpeechInput.cancel().catch(() => {}); });
    },
    cancel() {
      segment.halted = true;
      if (segment.started) void SpeechInput.cancel().catch(() => {});
    },
  };
}

// Un riconoscitore nuovo per segmento: niente doppioni su Chrome Android.
function browserAdapter(): DictationAdapter {
  let recognition: BrowserRecognition | null = null;
  return {
    start({ onPartial, onReady }) {
      return new Promise<string>((resolve, reject) => {
        const w = window as unknown as { SpeechRecognition?: new () => BrowserRecognition; webkitSpeechRecognition?: new () => BrowserRecognition };
        const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
        if (!Ctor) throw new Error('Dettatura non disponibile in questo browser.');
        const current = (recognition = new Ctor());
        let text = '';
        let failure: Error | null = null;
        current.lang = 'it-IT';
        current.interimResults = true;
        current.continuous = false;
        current.onstart = onReady;
        current.onresult = ({ results }) => {
          text = Array.from(results, (result) => result[0].transcript).join(' ');
          onPartial(text);
        };
        current.onerror = ({ error }) => {
          if (error === 'not-allowed' || error === 'service-not-allowed') failure = new Error(DENIED_HELP);
          else if (error === 'no-speech') failure = speechError('Non ho sentito niente: riprova.', 'NO_SPEECH');
          else if (error !== 'aborted') failure = new Error('Microfono non disponibile.');
        };
        current.onend = () => { if (failure) reject(failure); else resolve(text); };
        current.start();
      });
    },
    stop() {
      try { recognition?.stop(); } catch { recognition?.abort(); }
    },
    cancel() { recognition?.abort(); },
  };
}

// Puntini della barra di registrazione: decorativi, NON sono il volume vero della voce.
function Dots() {
  return Array.from({ length: 28 }, (_, i) => <i key={i} style={{ animationDelay: `${-((i * 5) % 14) / 10}s` }} />);
}

export function VoiceInput({ text, onText, onInsert, busy, onError, placeholder = 'Cosa hai mangiato?', multiline = false }: {
  text: string; onText: (text: string) => void; onInsert: () => void;
  busy: boolean; onError: (message: string) => void;
  placeholder?: string; multiline?: boolean;
}) {
  const [phase, setPhase] = useState<DictationPhase>('idle');
  const [holding, setHolding] = useState(false);
  const phaseRef = useRef<DictationPhase>('idle');
  const dictation = useRef<ReturnType<typeof createDictation> | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const active = phase === 'starting' || phase === 'listening';
  const latest = useRef({ text, onText, onError });
  latest.current = { text, onText, onError };
  const before = useRef(text); // testo esatto prima di registrare (per la X)
  const dictated = useRef(text); // ultimo testo scritto dalla dettatura
  const insertPending = useRef(false); // freccia premuta durante la registrazione

  const [gesture] = useState(() => createPressGesture({
    isActive: () => phaseRef.current === 'starting' || phaseRef.current === 'listening',
    isStarting: () => phaseRef.current === 'starting',
    start: () => {
      if (dictation.current?.active) return;
      input.current?.blur();
      controls.current?.scrollIntoView({ block: 'center' });
      insertPending.current = false;
      before.current = dictated.current = latest.current.text;
      dictation.current = createDictation({
        prefix: latest.current.text.trimEnd(),
        adapter: isAndroidApp() ? androidAdapter() : browserAdapter(),
        onText: (value) => { dictated.current = value; latest.current.onText(value); },
        onPhase: (next) => { phaseRef.current = next; setPhase(next); },
        onError: (message) => { insertPending.current = false; latest.current.onError(message); },
      });
      dictation.current.start();
    },
    stop: () => dictation.current?.stop(),
    onHold: setHolding,
  }));

  useAndroidBack(() => dictation.current?.stop(), 90, active);

  useEffect(() => {
    const showControls = () => {
      if (document.activeElement === input.current) controls.current?.scrollIntoView({ block: 'center' });
    };
    const cancel = () => {
      insertPending.current = false;
      dictation.current?.cancel();
      gesture.cancel();
    };
    const hidden = () => { if (document.hidden) cancel(); };
    document.addEventListener('visibilitychange', hidden);
    window.visualViewport?.addEventListener('resize', showControls);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.visualViewport?.removeEventListener('resize', showControls);
      cancel();
    };
  }, [gesture]);

  // Inserisce una volta sola, quando la dettatura e' chiusa e il testo finale e' nelle props.
  useEffect(() => {
    if (!insertPending.current || phase !== 'idle' || text !== dictated.current) return;
    insertPending.current = false;
    if (text.trim()) onInsert();
  }, [phase, text]);

  const cancelRecording = () => {
    insertPending.current = false;
    dictation.current?.cancel();
    gesture.cancel();
    onText(before.current);
  };
  const arrow = () => {
    if (phase === 'idle') { onInsert(); return; }
    insertPending.current = true;
    dictation.current?.stop();
    gesture.cancel();
  };

  useEffect(() => {
    const element=input.current;
    if(!element) return;
    element.style.height='auto';
    element.style.height=`${Math.min(element.scrollHeight,128)}px`;
  },[text]);

  const recording = phase !== 'idle';
  const hint = busy ? 'Leggo…' : 'Tocca il microfono, oppure tienilo premuto, e parla.';

  return (
    <div ref={controls} className="mt-3 space-y-2.5">
      <div className="rounded-2xl pb-1 bg-neutral-900/80 text-neutral-100 border border-blue-700/50 focus-within:border-blue-400">
        <textarea ref={input} value={text} onChange={(event) => onText(event.target.value)} readOnly={recording}
          onFocus={() => requestAnimationFrame(() => controls.current?.scrollIntoView({ block: 'center' }))}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !multiline) { event.preventDefault(); if (phase === 'idle') onInsert(); } }}
          placeholder={placeholder} rows={multiline ? 3 : 1}
          className="block w-full resize-none overflow-y-auto leading-6 bg-transparent placeholder-neutral-400 text-base px-4 pt-3 pb-1 outline-none" />
        <div className="flex items-center gap-1 h-12 px-1">
          <div className="flex-1 min-w-0 flex items-center gap-1">
            {recording ? (
              <>
                <button type="button" onClick={cancelRecording} aria-label="Annulla registrazione"
                  className="shrink-0 w-12 h-12 rounded-full flex items-center justify-center bg-neutral-700 text-neutral-100">
                  <X size={23} aria-hidden="true" />
                </button>
                <div aria-hidden="true" className={`rec-dots ${phase === 'listening' ? 'rec-dots-on' : phase === 'starting' ? 'opacity-40' : ''}`}>
                  <div><span><Dots /></span><span><Dots /></span></div>
                </div>
              </>
            ) : (
              <span aria-hidden="true" className="pl-3 text-[13px] leading-[18px] text-neutral-400">{hint}</span>
            )}
          </div>
          {/* Microfono e quadrato sono lo stesso pulsante: tiene il pointer capture. */}
          <button type="button" disabled={busy || phase === 'finishing'}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              gesture.down();
            }}
            onPointerUp={(event) => { if (event.isPrimary) gesture.up(); }}
            onPointerCancel={(event) => { if (event.isPrimary) gesture.cancel(); }}
            onContextMenu={(event) => event.preventDefault()}
            onClick={(event) => { if (event.detail === 0) gesture.key(); }}
            style={{ WebkitTouchCallout: 'none' }}
            aria-label={recording ? 'Ferma e trascrivi' : 'Attiva microfono'} aria-pressed={active}
            className={`shrink-0 w-12 h-12 touch-none select-none rounded-full flex items-center justify-center disabled:opacity-60 ${recording ? 'bg-red-600 text-white' : 'text-neutral-300 hover:bg-neutral-700'}`}>
            {recording ? <Square size={18} fill="currentColor" aria-hidden="true" /> : <Mic size={23} aria-hidden="true" />}
          </button>
          <button type="button" onClick={arrow} aria-label={recording ? 'Ferma e inserisci' : 'Inserisci'}
            disabled={busy || phase === 'finishing' || (!recording && !text.trim())}
            className="shrink-0 w-12 h-12 rounded-full flex items-center justify-center bg-blu hover:brightness-110 disabled:opacity-50">
            {busy ? <Loader2 size={23} className="animate-spin" aria-hidden="true" /> : <ArrowUp size={23} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <p role="status" className={recording ? 'text-[13px] leading-5 text-neutral-400 text-center' : 'sr-only'}>
        {phase === 'starting' ? 'Avvio microfono…'
          : phase === 'listening' ? (holding ? 'Ti ascolto… rilascia per fermare.' : 'Ti ascolto… ritocca per fermare.')
          : phase === 'finishing' ? 'Trascrivo…'
          : hint}
      </p>
    </div>
  );
}
