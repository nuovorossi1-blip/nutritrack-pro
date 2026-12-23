import { CookingWeights } from './CookingWeights';
import { useAndroidBack } from '../native/navigation';
import { X } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { MealKey } from '../types';
import { MEALS } from '../types';
import { foodPreparation, macrosFor, portionLabel, rawGrams, sumMacros } from '../lib/nutrition';
import { needsStateCheck, type LoneQuantity, type ParsedEntry } from '../lib/parser';
import { NumberInput } from './NumberInput';
import { plausibilityWarnings } from '../lib/plausibility';

interface Props {
  entries: ParsedEntry[];
  /** Pasto detto nella frase; se manca va scelto, non indovinato dall'ora. */
  meal: MealKey | null;
  /** Voci lette dall'AI: valori stimati, da controllare. */
  ai?: boolean;
  fixedMeal?: boolean;
  /** Piu' pasti nella frase: il pasto si sceglie voce per voce. */
  multi?: boolean;
  /** Quantita' dette senza alimento: si chiede di che cosa sono. */
  lone?: LoneQuantity[];
  onResolveLone?: (q: LoneQuantity, name: string) => Promise<ParsedEntry[]>;
  dayLabel: string;
  onConfirm: (entries: ParsedEntry[], meal: MealKey) => void;
  onClose: () => void;
}

const loneTitle = (q: LoneQuantity) => `${String(q.value).replace('.', ',')}${q.grams ? ' g' : ''} di cosa?`;

// Domanda per un numero senza alimento: si scrive il nome oppure si ignora.
function LoneCard({ q, resolve, onDone }: {
  q: LoneQuantity;
  resolve?: (q: LoneQuantity, name: string) => Promise<ParsedEntry[]>;
  onDone: (added: ParsedEntry[]) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // "Ignora" mentre cerca: la risposta che arriva dopo non va aggiunta.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const title = loneTitle(q);
  const add = async () => {
    if (!text.trim() || busy || !resolve) return;
    setBusy(true);
    setError('');
    try {
      const added = await resolve(q, text);
      if (alive.current) onDone(added);
    } catch (e) {
      if (alive.current) {
        setError((e as Error).message);
        setBusy(false);
      }
    }
  };

  return (
    <form onSubmit={(ev) => { ev.preventDefault(); void add(); }} className="rounded-2xl border border-gold-400 p-3 space-y-2">
      <div className="text-sm font-extrabold">
        {title}
        {q.meal && <span className="ml-2 text-neutral-400">{MEALS.find((m) => m.key === q.meal)!.label}</span>}
      </div>
      <input
        aria-label={title}
        placeholder="es. albumi"
        value={text}
        onChange={(ev) => setText(ev.target.value)}
        className="w-full min-h-[44px] text-base px-3 rounded-xl bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700"
      />
      <div className="grid grid-cols-2 gap-2">
        <button type="submit" disabled={!text.trim() || busy} className="min-h-[44px] rounded-xl text-sm font-bold bg-blu text-white disabled:opacity-40">
          {busy ? 'Cerco…' : 'Aggiungi'}
        </button>
        <button type="button" onClick={() => onDone([])} className="min-h-[44px] rounded-xl text-sm font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-500">
          Ignora
        </button>
      </div>
      {error && <p role="alert" className="text-[13px] font-semibold text-red-500">{error}</p>}
    </form>
  );
}

// Riepilogo dell'inserimento a parole: niente viene aggiunto finche' pasto e
// quantita' non sono chiari.
export function QuickConfirm({ entries: initial, meal: initialMeal, ai, fixedMeal, multi, lone, onResolveLone, dayLabel, onConfirm, onClose }: Props) {
  useAndroidBack(onClose);
  const [entries, setEntries] = useState(initial);
  const [meal, setMeal] = useState<MealKey | null>(initialMeal);
  const set = (i: number, e: ParsedEntry) => setEntries((list) => list.map((x, j) => (j === i ? e : x)));
  const [open, setOpen] = useState(() => (lone || []).map((q, id) => ({ q, id })));
  const missingQty = entries.some((e) => rawGrams(e.food, e.portion) <= 0);
  const total = sumMacros(entries.map((e) => macrosFor(e.food, rawGrams(e.food, e.portion))));
  const chip = (active: boolean) => `py-2 rounded-xl text-xs font-bold transition ${active ? 'bg-blu text-white' : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500'}`;

  const missingMeal = multi ? entries.some((e) => !e.meal) : !meal;
  // Con piu' pasti: voci raggruppate (prima quelle senza pasto), nell'ordine detto.
  const groups = multi ? [...new Set(entries.map((e) => e.meal ?? null))].sort((a, b) => Number(!!a) - Number(!!b)) : [];
  const order = entries.map((_, i) => i);
  if (multi) order.sort((a, b) => groups.indexOf(entries[a].meal ?? null) - groups.indexOf(entries[b].meal ?? null));
  const mealChips = (current: MealKey | null | undefined, pick: (m: MealKey) => void, size = '') => (
    <div className="grid grid-cols-4 gap-1.5">
      {MEALS.map((m) => (
        <button key={m.key} onClick={() => pick(m.key)} className={`${chip(current === m.key)} ${size}`}>
          {m.key === 'spuntini' ? 'Spuntino' : m.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="safe-sheet-overlay fixed inset-0 z-50 bg-neutral-950/60 flex items-end sm:items-center justify-center" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ios-sheet safe-bottom-sheet bg-white dark:bg-neutral-900 w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-extrabold">Controlla prima di aggiungere</h3>
            <p className="text-xs text-neutral-400">{dayLabel}</p>
            {ai && <p className="text-[12px] text-blue-600 dark:text-gold-400 mt-1">Letto dall'AI: valori stimati per 100 g, controllali. Gli alimenti nuovi restano salvati per le prossime volte.</p>}
          </div>
          <button aria-label="Chiudi" onClick={onClose} className="text-neutral-400 p-1">
            <X size={20} />
          </button>
        </div>

        {open.map(({ q, id }) => (
          <LoneCard key={id} q={q} resolve={onResolveLone} onDone={(added) => {
            setEntries((list) => [...list, ...added]);
            setOpen((list) => list.filter((x) => x.id !== id));
          }} />
        ))}

        {multi ? null : fixedMeal ? <p className="text-sm font-bold">{MEALS.find(m => m.key === meal)?.label}</p> : <div>
          <div className={`text-xs font-bold mb-1.5 ${meal ? 'text-neutral-500' : 'text-red-500'}`}>{meal ? 'Pasto' : 'In quale pasto?'}</div>
          {mealChips(meal, setMeal)}
        </div>}

        {order.map((i, pos) => {
          const e = entries[i];
          const group = e.meal ?? null;
          const heading = multi && (pos === 0 || (entries[order[pos - 1]].meal ?? null) !== group);
          const stateMenu = !!e.food.cookedFactor && foodPreparation(e.food) !== 'cooked' && !e.portion.cookingYield;
          const askState = stateMenu && (needsStateCheck(e) || (!!multi && !e.stateGiven));
          const g = rawGrams(e.food, e.portion);
          const m = macrosFor(e.food, g);
          const pieces = e.portion.mode === 'pieces';
          return (
            <Fragment key={i}>
            {heading && (
              <h4 className={`text-sm font-extrabold ${group ? '' : 'text-red-500'}`}>{group ? MEALS.find((m) => m.key === group)!.label : 'In quale pasto?'}</h4>
            )}
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-700 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold">
                  {e.food.name}
                  {e.food.source === 'ai' && <span className="ml-1.5 text-[12px] font-extrabold rounded-md px-1.5 py-0.5 bg-gold text-neutral-950 align-middle">AI</span>}
                  <span className="block text-[12px] font-semibold text-neutral-400">
                    per 100 g: {e.food.kcal} kcal · C {e.food.carbs} · P {e.food.pro} · G {e.food.fats}
                  </span>
                  {plausibilityWarnings(e.food).map((w) => (
                    <span key={w} className="block text-[12px] font-semibold text-gold-600 dark:text-gold-300">
                      ⚠ {w}
                    </span>
                  ))}
                </span>
                {entries.length > 1 && (
                  <button aria-label="Togli" onClick={() => setEntries((list) => list.filter((_, j) => j !== i))} className="text-neutral-400 p-1">
                    <X size={16} />
                  </button>
                )}
              </div>
              {multi && mealChips(e.meal, (m) => set(i, { ...e, meal: m }), 'min-h-[44px]')}
              {askState && <div className="text-[13px] font-bold">Pesato crudo o cotto?</div>}
              <div className="flex gap-2 items-center">
                <NumberInput
                  value={e.portion.qty || undefined}
                  placeholder={pieces ? 'quanti?' : 'grammi?'}
                  onChange={(n) => set(i, { ...e, portion: { ...e.portion, qty: n ?? 0 }, qtyGiven: true })}
                  className={`w-24 text-center font-extrabold bg-neutral-50 dark:bg-neutral-800 rounded-xl py-2 border ${g <= 0 ? 'border-red-400' : 'border-neutral-200 dark:border-neutral-700'}`}
                />
                {e.food.pieceWeight ? (
                  <select
                    value={e.portion.mode}
                    onChange={(ev) => set(i, { ...e, portion: { ...e.portion, mode: ev.target.value as 'grams' | 'pieces', qty: 0 } })}
                    className="flex-1 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl px-2 py-2 text-xs font-semibold"
                  >
                    <option value="pieces">{e.food.unitPlural || 'pezzi'} ({e.food.pieceWeight}g)</option>
                    <option value="grams">grammi</option>
                  </select>
                ) : (
                  <span className="text-xs font-bold text-neutral-400">grammi</span>
                )}
                {stateMenu ? (
                  <select
                    value={e.portion.cooked ? 'cotto' : 'crudo'}
                    onChange={(ev) => set(i, { ...e, portion: { ...e.portion, cooked: ev.target.value === 'cotto' } })}
                    className="bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl px-2 py-2 text-xs font-semibold"
                  >
                    <option value="crudo">crudo</option>
                    <option value="cotto">cotto</option>
                  </select>
                ) : null}
              </div>
              <CookingWeights food={e.food} portion={e.portion} onChange={(portion) => set(i, {...e, portion})} />
              <div className={`text-[12px] font-semibold ${g <= 0 ? 'text-red-500' : 'text-neutral-500'}`}>
                {g <= 0 ? 'Quantità non indicata: scrivila qui sopra' : `${portionLabel(e.food, e.portion)} · ${m.kcal} kcal · C ${m.carbs} · P ${m.pro} · G ${m.fats}`}
              </div>
            </div>
            </Fragment>
          );
        })}

        {/* Sempre visibile anche con un elenco lungo. */}
        <div className="sticky z-10 bg-white dark:bg-neutral-900 pt-2 -bottom-5 -mb-5 pb-5">
        <button
          disabled={open.length > 0 || missingMeal || missingQty || entries.length === 0}
          onClick={() => {
            const first = multi ? entries[0]?.meal : meal;
            if (first) onConfirm(entries, first);
          }}
          className="add-button w-full bg-blu hover:brightness-110 disabled:opacity-40 text-white font-bold rounded-2xl"
        >
          {open.length ? `Rispondi: ${loneTitle(open[0].q)}` : missingMeal ? 'Scegli il pasto' : missingQty ? 'Indica le quantità' : multi ? `Aggiungi ${entries.length} alimenti · ${total.kcal} kcal` : `Aggiungi a ${MEALS.find((m) => m.key === meal)!.label.toLowerCase()} · ${total.kcal} kcal`}
        </button>
        </div>
      </div>
    </div>
  );
}
