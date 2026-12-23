import type { Food, MealKey, QtyMode } from '../types';
import { foodPreparation, type Portion } from './nutrition';

// Inserimento a parole: riconoscimento per parole chiave, nessuna AI.
// Ogni regola confronta le PAROLE intere (non pezzi di parola): cosi'
// "panna" non diventa pane e "melanzane" non diventa mela.

interface Rule {
  word: RegExp;
  id: string;
  /** Come si conta di solito (pezzi o grammi) quando la quantita' manca. */
  mode: QtyMode;
}

const RULES: Rule[] = [
  { word: /^album[ei]$/, id: 'f_white', mode: 'pieces' },
  { word: /^tuorl[oi]$/, id: 'f_yolk', mode: 'pieces' },
  { word: /^uov[oa]$/, id: 'f_egg', mode: 'pieces' },
  { word: /^poll[oi]$/, id: 'f3', mode: 'grams' },
  { word: /^tacchin[oi]$/, id: 'f4', mode: 'grams' },
  { word: /^(manzo|macinat[oa])$/, id: 'f5', mode: 'grams' },
  { word: /^salmone$/, id: 'f6', mode: 'grams' },
  { word: /^(merluzz[oi]|nasell[oi])$/, id: 'f7', mode: 'grams' },
  { word: /^tonno$/, id: 'f8', mode: 'grams' },
  { word: /^(riso|basmati)$/, id: 'f11', mode: 'grams' },
  { word: /^(pasta|spaghetti|rigatoni|penne|fusilli|maccheroni|farfalle|linguine)$/, id: 'f12', mode: 'grams' },
  { word: /^(avena|fiocchi)$/, id: 'f14', mode: 'grams' },
  { word: /^pane$/, id: 'f16', mode: 'pieces' },
  { word: /^patat[ae]$/, id: 'f17', mode: 'grams' },
  { word: /^olio$/, id: 'f21', mode: 'pieces' },
  { word: /^(arachidi|peanut)$/, id: 'f22', mode: 'pieces' },
  { word: /^(mandorl[ae]|noci)$/, id: 'f23', mode: 'grams' },
  { word: /^(yogurt|fage)$/, id: 'f26', mode: 'pieces' },
  { word: /^latte$/, id: 'f27', mode: 'grams' },
  { word: /^mel[ae]$/, id: 'f28', mode: 'pieces' },
  { word: /^banan[ae]$/, id: 'f29', mode: 'pieces' },
];

const NUMBER_WORDS: Record<string, number> = {
  un: 1, uno: 1, una: 1, mezzo: 0.5, mezza: 0.5, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10,
};

const COOKED = /^(cott[oaie]|bollit[oaie]|piastrat[oaie]|less[oaie]|grigliat[oaie]|al forno)$/;
const UNIT_WORDS = /^(fett[ae]|pezz[oi]|porzion[ei]|misurin[oi]|scoop|tranc[io]|filett[oi]|scatolett[ae]|vasett[oi]|cucchia(io|i|ino|ini)|tazz[ae]|manciat[ae])$/;

export function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, ' ');
}

export function mealFromText(text: string): MealKey | null {
  const w = normalize(text).split(/[^a-z]+/);
  if (w.some((x) => /^colazion[ei]$/.test(x))) return 'colazione';
  if (w.some((x) => /^pranz[oi]$/.test(x))) return 'pranzo';
  if (w.some((x) => /^cen[ae]$/.test(x))) return 'cena';
  if (w.some((x) => /^(spuntin[oi]|merend[ae]|snack|extra)$/.test(x))) return 'spuntini';
  return null;
}

export interface ParsedEntry {
  food: Food;
  portion: Portion;
  /** false se nella frase non c'e' nessuna quantita': va chiesta, non inventata. */
  qtyGiven: boolean;
  /** Pasto della voce, solo quando la frase ha piu' pasti. */
  meal?: MealKey | null;
  /** true se nella frase c'e' scritto crudo o cotto per questo alimento. */
  stateGiven?: boolean;
}

/** Peso che cambia molto fra crudo e cotto e stato non detto: va chiesto. */
export function needsStateCheck(e: ParsedEntry): boolean {
  const factor = e.food.cookedFactor;
  if (!factor || foodPreparation(e.food) === 'cooked' || e.stateGiven) return false;
  const grams = e.portion.mode === 'pieces' ? e.portion.qty * (e.food.pieceWeight || 0) : e.portion.qty;
  return (factor > 1.5 && grams >= 180) || (factor < 1 && e.portion.mode === 'pieces');
}

const GRAM_UNITS: Record<string, number> = { g: 1, gr: 1, grammo: 1, grammi: 1, ml: 1, kg: 1000, chili: 1000 };

type Token =
  | { kind: 'food'; food: Food; rule?: Rule; stated?: boolean }
  | { kind: 'qty'; value: number; grams: boolean; article?: boolean }
  | { kind: 'unit' }
  | { kind: 'cooked' }
  | { kind: 'raw' }
  | { kind: 'word'; text: string };

const RAW = /^crud[oaie]$/;
const isStateWord = (w: string) => RAW.test(w) || COOKED.test(w);

const SEP = /\s+e\s+|\s+con\s+|(?<!\d),|,(?!\d)|\+|;|\s+poi\s+/;

/**
 * Nomi salvati che contengono "e"/"con" ("pizza tonno e cipolle", "panino prosciutto e formaggio"):
 * prima di dividere la frase sui separatori vengono sostituiti da un segnaposto, cosi' restano interi.
 */
function protectNames(text: string, foods: Food[]): { text: string; held: Map<string, Food> } {
  const held = new Map<string, Food>();
  let t = text;
  const named = foods
    .filter((f) => f.source !== 'base')
    .flatMap((f) => [f.name, f.brand ? `${f.name} ${f.brand}` : f.name].map((name) => ({ f, n: normalize(name).split(/[^a-z0-9]+/).filter(Boolean).join(' ') })))
    .filter((x) => SEP.test(` ${x.n} `) || /^\d/.test(x.n))
    .sort((a, b) => b.n.length - a.n.length);
  named.forEach(({ f, n }, i) => {
    const re = new RegExp(`(^|[^a-z0-9])${n.replace(/ /g, '[^a-z0-9]+')}(?=[^a-z0-9]|$)`, 'g');
    if (!re.test(t)) return;
    const key = `zzsalvato${String(i).replace(/\d/g, (d) => 'abcdefghij'[+d])}`;
    t = t.replace(re, `$1${key}`);
    held.set(key, f);
  });
  return { text: t, held };
}

/** Alimento che inizia alla parola i: segnaposto dei nomi protetti, poi quelli salvati (nome intero), poi le regole. */
function foodAt(words: string[], i: number, foods: Food[], held?: Map<string, Food>): { food: Food; rule?: Rule; len: number } | null {
  const kept = held?.get(words[i]);
  if (kept) return { food: kept, len: 1 };
  let best: { food: Food; len: number } | null = null;
  for (const f of foods) {
    // Le voci base con alias espliciti (es. pane bianco/integrale) precedono
    // le regole generiche, senza cambiare il comportamento delle altre basi.
    if (f.source === 'base' && !f.aliases?.length) continue;
    for (const candidate of [f.name, `${f.name} ${f.brand || ''}`, ...(f.aliases || [])]) {
      const name = normalize(candidate).split(/[^a-z0-9]+/).filter(Boolean);
      if (name.length && name.join(' ').length >= 3 && name.every((w, k) => words[i + k] === w) && (!best || name.length > best.len)) best = { food: f, len: name.length };
    }
  }
  if (best) return best;
  for (const r of RULES) {
    if (r.word.test(words[i])) {
      const food = foods.find((f) => f.id === r.id);
      if (food) return { food, rule: r, len: 1 };
    }
  }
  return null;
}

function tokenize(chunk: string, foods: Food[], held?: Map<string, Food>): Token[] {
  const words = chunk.match(/\d+(?:[.,]\d+)?|[a-z]+|%/g) || [];
  const out: Token[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^\d/.test(w)) {
      const value = parseFloat(w.replace(',', '.'));
      const next = words[i + 1];
      if (next === '%') {
        i++; // "yogurt 0%": e' una caratteristica, non una quantita'
        continue;
      }
      if (next && GRAM_UNITS[next]) {
        out.push({ kind: 'qty', value: value * GRAM_UNITS[next], grams: true });
        i++;
      } else out.push({ kind: 'qty', value, grams: false });
      continue;
    }
    if (NUMBER_WORDS[w] !== undefined) {
      const next = words[i + 1];
      if (next && GRAM_UNITS[next]) {
        out.push({ kind: 'qty', value: NUMBER_WORDS[w] * GRAM_UNITS[next], grams: true }); // "mezzo kg"
        i++;
      } else out.push({ kind: 'qty', value: NUMBER_WORDS[w], grams: false, article: /^(un|uno|una)$/.test(w) });
      continue;
    }
    if (w === 'al' && words[i + 1] === 'forno') {
      out.push({ kind: 'cooked' });
      i++;
      continue;
    }
    const hit = foodAt(words, i, foods, held);
    if (hit) {
      // "riso cotto" come nome o alias: lo stato e' stato detto anche se fa parte del nome.
      out.push({ kind: 'food', food: hit.food, rule: hit.rule, stated: words.slice(i, i + hit.len).some(isStateWord) });
      i += hit.len - 1;
      continue;
    }
    out.push(UNIT_WORDS.test(w) ? { kind: 'unit' } : COOKED.test(w) ? { kind: 'cooked' } : RAW.test(w) ? { kind: 'raw' } : { kind: 'word', text: w });
  }
  return out;
}

type Qty = Extract<Token, { kind: 'qty' }>;

/** Per ogni alimento del pezzo: le parti che gli toccano e la quantita' che usa. */
function assignTokens(tokens: Token[]) {
  const foodIdx = tokens.map((t, i) => (t.kind === 'food' ? i : -1)).filter((i) => i >= 0);
  const owner = (i: number) => foodIdx.find((f) => f > i) ?? [...foodIdx].reverse().find((f) => f < i)!;
  return foodIdx.map((fi) => {
    const t = tokens[fi] as Extract<Token, { kind: 'food' }>;
    const mine = tokens.filter((_, i) => i !== fi && tokens[i].kind !== 'food' && owner(i) === fi);
    // Piu' quantita' ("80 due uova"): vale l'ultima prima dell'alimento, altrimenti la prima dopo.
    const isQty = (x: Token): x is Qty => x.kind === 'qty' && x.value > 0 && mine.includes(x);
    const qty = tokens.slice(0, fi).reverse().find(isQty) ?? tokens.slice(fi + 1).find(isQty);
    return { index: fi, t, mine, qty };
  });
}

/**
 * Ogni pezzo di frase puo' avere piu' alimenti ("2 uova 100 g di albume"):
 * quantita', unita' e "cotto" vanno all'alimento che segue; se dopo non c'e'
 * nessun alimento ("pasta 80g", "pasta cotta"), a quello prima.
 */
export function parseFoodText(text: string, foods: Food[]): ParsedEntry[] {
  const out: ParsedEntry[] = [];
  const { text: safe, held } = protectNames(normalize(text), foods);
  for (const chunk of safe.split(SEP)) {
    for (const { t, mine, qty } of assignTokens(tokenize(chunk, foods, held))) {
      const unit = mine.some((x) => x.kind === 'unit');
      const cooked = mine.some((x) => x.kind === 'cooked') && !!t.food.cookedFactor;
      const pw = t.food.pieceWeight;
      let portion: Portion;
      if (qty?.grams) portion = { mode: 'grams', qty: qty.value, cooked };
      else if (qty && !pw && (unit || qty.value <= 10)) portion = { mode: 'grams', qty: 0, cooked };
      else if (qty) portion = pw && (unit || t.rule?.mode === 'pieces' || qty.value <= 10) ? { mode: 'pieces', qty: qty.value, cooked } : { mode: 'grams', qty: qty.value, cooked };
      else portion = { mode: pw && (unit || t.rule?.mode === 'pieces') ? 'pieces' : 'grams', qty: 0, cooked };
      const stateGiven = !!t.stated || mine.some((x) => x.kind === 'cooked' || x.kind === 'raw');
      out.push({ food: t.food, portion, qtyGiven: !!qty && portion.qty > 0, stateGiven });
    }
  }
  return out;
}

// Parole che non sono alimenti: se dopo averle tolte resta qualcosa che l'elenco
// non conosce ("lasagne", "cornetto"), la frase va all'AI.
const NOT_FOOD = new Set(
  (
    'ho hai ha abbiamo mangiato mangiata mangiati mangiate bevuto bevuta preso presa fatto fatta a al alla allo ai agli alle di del della dello dei degli delle da dal dalla in nel nella con e ed o poi per il lo la i gli le un uno una oggi ieri stamattina stasera sera mattina pomeriggio notte ' +
    'colazione pranzo cena spuntino spuntini merenda snack extra circa tipo piu meno anche solo po poco tanto tanta mezzo mezza grammi grammo g gr kg ml chili ' +
    'greco greca magro magra integrale integrali intero intera scremato scremata parzialmente fresco fresca bianco bianca extravergine oliva naturale medio media grande piccolo piccola crudo cruda ' +
    'sgocciolato total zero light petto fesa filetto filetti fetta fette pezzo pezzi porzione porzioni vasetto vasetti cucchiaio cucchiai cucchiaino cucchiaini tazza tazze manciata manciate trancio tranci scatoletta scatolette'
  ).split(' '),
);

export function unknownWords(text: string, foods: Food[]): string[] {
  const { text: safe, held } = protectNames(normalize(text), foods);
  return safe.split(SEP).flatMap((chunk) => unknownInChunk(chunk, foods, held));
}

/** Parole sconosciute di un pezzo gia' diviso (con i nomi salvati protetti). */
function unknownInChunk(chunk: string, foods: Food[], held: Map<string, Food>): string[] {
  const out: string[] = [];
  const words = chunk.match(/\d+(?:[.,]\d+)?|[a-z]+|%/g) || [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === 'al' && words[i + 1] === 'forno') {
      i++;
      continue;
    }
    if (!/^[a-z]{3,}$/.test(w) || NUMBER_WORDS[w] !== undefined || isStateWord(w)) continue;
    // Prima gli alimenti: "fette biscottate" inizia con una parola di unita' ma e' un nome.
    const hit = foodAt(words, i, foods, held);
    if (hit) {
      i += hit.len - 1;
      continue;
    }
    if (NOT_FOOD.has(w) || UNIT_WORDS.test(w)) continue;
    out.push(w);
  }
  return out;
}

/** Quantita' detta senza dire di quale alimento: va chiesto. */
export interface LoneQuantity {
  value: number;
  grams: boolean;
  meal?: MealKey | null;
}

/** Parole che possono stare dopo un numero senza dire di che cosa e'. "da" no: "2 da 125 g". */
const LONE_FILLER = new Set('di del dello della dei degli delle a al alla per colazione pranzo cena spuntino spuntini merenda snack extra circa'.split(' '));

export function loneQuantities(text: string, foods: Food[]): LoneQuantity[] {
  const out: LoneQuantity[] = [];
  const { text: safe, held } = protectNames(normalize(text), foods);
  const chunks = safe.split(SEP).filter((c) => c.trim());
  // true se l'ultimo alimento dei pezzi gia' letti era senza quantita'.
  let lastOpen = false;
  chunks.forEach((chunk, c) => {
    const tokens = tokenize(chunk, foods, held);
    const found = assignTokens(tokens);
    tokens.forEach((q, i) => {
      if (q.kind !== 'qty' || q.value <= 0 || q.article || found.some((f) => f.qty === q)) return;
      const next = tokens.slice(i + 1).find((x) => !(x.kind === 'word' && LONE_FILLER.has(x.text)));
      if (next && !(next.kind === 'qty' && !next.article && next.value !== q.value)) return;
      const prev = tokens[i - 1];
      if (prev?.kind === 'word' && /^(alle|ore|da)$/.test(prev.text)) return; // "alle 8", "una mela da 150 g"
      // Il numero riguarda l'alimento prima, se quello non ha quantita' o non e' conosciuto.
      const before = [...found].reverse().find((f) => f.index < i);
      // "lasagne 80 g": il peso e' dell'alimento sconosciuto appena detto.
      if (tokens.slice(before ? before.index + 1 : 0, i).some((x) => x.kind === 'word' && x.text.length >= 3 && !NOT_FOOD.has(x.text))) return;
      if (before ? !before.qty : lastOpen || (c > 0 && unknownInChunk(chunks[c - 1], foods, held).length > 0)) return;
      out.push({ value: q.value, grams: q.grams });
    });
    if (found.length) lastOpen = !found[found.length - 1].qty;
  });
  return out;
}

export interface MealPart {
  text: string;
  meal: MealKey | null;
}

const MEAL_MARKER = /(?<![a-z])(?:(?:a|per|come|di|al|allo|alla|nello|nella)\s+)?(colazion[ei]|pranz[oi]|cen[ae]|spuntin[oi]|merend[ae]|snack)(?![a-z])/g;
/** Parole che da sole non sono ne' un alimento ne' una quantita'. */
const FILLER = new Set(
  'oggi ieri stamattina stasera stanotte sera mattina pomeriggio ho hai abbiamo mangiato mangiata mangiati mangiate bevuto bevuta preso presa fatto fatta poi e ed dopo invece mentre anche allora a per come di d al allo alla nel nello nella il lo la l'.split(' '),
);
const EDGE_START = /^(?:[\s,;.:]+|(?:e|poi|dopo|invece|mentre)(?![\p{L}\d]))+/iu;
const EDGE_END = /(?:[\s,;.:]+|(?<![\p{L}\d])(?:e|poi|dopo|invece|mentre))+$/iu;
const trimPart = (text: string) => text.replace(EDGE_START, '').replace(EDGE_END, '');

const words = (text: string) => normalize(text).match(/\d+|[a-z]+/g) || [];
// "cotta" o "al forno" da soli non sono un alimento: restano col pezzo prima.
const hasContent = (text: string) => words(text).some((w) => !FILLER.has(w) && !isStateWord(w) && w !== 'forno');

/** Testo normalizzato e, per ogni suo carattere, la posizione nell'originale (normalize puo' accorciarlo). */
function plainWithMap(text: string): { plain: string; from: number[] } {
  let plain = '';
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) {
    for (const c of normalize(text[i])) {
      plain += c;
      from.push(i);
    }
  }
  return { plain, from };
}

const OF_WORDS = new Set(['di', 'd', 'del', 'della', 'dei', 'delle', 'al', 'forno']);
const isNumber = (w: string) => /^\d/.test(w) || NUMBER_WORDS[w] !== undefined;
/** Parola che accompagna una quantita' senza essere il nome dell'alimento. */
const isMeasure = (w: string) => !!GRAM_UNITS[w] || UNIT_WORDS.test(w) || isStateWord(w) || OF_WORDS.has(w);
const isName = (w: string | undefined) => !!w && /^[a-z]+$/.test(w) && !isNumber(w) && !isMeasure(w) && !FILLER.has(w) && w !== 'con';

/**
 * Stacca l'ultima voce di un pezzo detto senza pause. Una voce nuova comincia a una
 * quantita' seguita da un nome; "e", "con" o la virgola davanti a lei si tolgono.
 */
function splitLastItem(text: string): [string, string] | null {
  const { plain, from } = plainWithMap(text);
  const tokens = Array.from(plain.matchAll(/\d+(?:[.,]\d+)?|[a-z]+|,/g), (m) => ({ w: m[0], start: from[m.index!], end: from[m.index! + m[0].length - 1] + 1 }));
  let named = false;
  let cut: [number, number] | null = null;
  tokens.forEach(({ w, start, end }, i) => {
    if (!named) named = isName(w);
    else if (w === 'e' || w === 'con' || w === ',') {
      // Solo davanti a una quantita': "pizza tonno e cipolle" e' un piatto unico.
      if (tokens[i + 1] && isNumber(tokens[i + 1].w)) {
        cut = [start, end];
        named = false;
      }
    } else if (isNumber(w)) {
      // "80 due uova": le quantita' di fila stanno nella stessa voce.
      let j = i + 1;
      while (j < tokens.length && (isNumber(tokens[j].w) || isMeasure(tokens[j].w))) j++;
      if (isName(tokens[j]?.w)) {
        cut = [start, start];
        named = false;
      }
    }
  });
  if (!cut) return null;
  const head = text.slice(0, cut[0]);
  const tail = text.slice(cut[1]);
  return hasContent(head) && hasContent(tail) ? [head, tail] : null;
}

/** Parole di pasto con la posizione nel testo originale. */
function mealMarkers(text: string): { start: number; end: number; meal: MealKey }[] {
  const { plain, from } = plainWithMap(text);
  return Array.from(plain.matchAll(MEAL_MARKER), (m) => ({
    start: from[m.index!],
    end: from[m.index! + m[0].length - 1] + 1,
    meal: mealFromText(m[1])!,
  }));
}

type Mark = ReturnType<typeof mealMarkers>[number];

// Confini forti fra una clausola e l'altra (mai dentro i numeri decimali).
const BOUNDARY = /(?<![\p{L}\d])(?:e\s+poi|poi|dopo)(?![\p{L}\d])|;|\n|(?<!\d)[.,]|[.,](?!\d)/giu;

/** Clausole della frase; anche la "e" subito prima di un pasto ne apre una nuova. */
function clauses(text: string, marks: Mark[]): { start: number; end: number; marks: Mark[] }[] {
  const cuts = Array.from(text.matchAll(BOUNDARY), (m) => [m.index!, m.index! + m[0].length]);
  for (const m of marks) {
    const e = text.slice(0, m.start).match(/(?<![\p{L}\d])e\s+$/iu);
    if (e) cuts.push([e.index!, m.start]);
  }
  cuts.sort((a, b) => a[0] - b[0]);
  cuts.push([text.length, text.length]);
  let start = 0;
  return cuts.map(([end, next]) => {
    const clause = { start, end: Math.max(start, end), marks: marks.filter((m) => m.start >= start && m.start < end) };
    start = Math.max(start, next);
    return clause;
  });
}

/**
 * Divide la frase in un pezzo per pasto; meal null = il pasto va chiesto.
 * Il pasto detto vale finche' non se ne nomina un altro.
 */
export function splitMeals(text: string): MealPart[] {
  const whole: MealPart[] = [{ text, meal: mealFromText(text) }];
  const marks = mealMarkers(text);
  if (new Set(marks.map((m) => m.meal)).size < 2) return whole;
  const list = clauses(text, marks);
  const parts: MealPart[] = [];
  let previous: MealKey | null = null;
  // true se l'ultimo pasto detto stava davanti al cibo: vale finche' non se ne dice un altro.
  let previousOpens = false;
  list.forEach((c, index) => {
    const slice = (from: number, to: number) => text.slice(from, to);
    if (!c.marks.length) {
      // Senza pasto: quello che chiude la clausola seguente, altrimenti quello gia' detto.
      const next = list.slice(index + 1).find((x) => x.marks.length);
      const closing = !!next && hasContent(slice(next.start, next.marks[0].start));
      const meal = closing && !(previous && previousOpens) ? next!.marks[0].meal : (previous ?? next?.marks[0].meal ?? null);
      parts.push({ text: slice(c.start, c.end), meal });
      return;
    }
    const pieces = [c.start, ...c.marks.map((m) => m.end)].map((from, i) => slice(from, c.marks[i]?.start ?? c.end));
    const last = c.marks.length;
    const opens = !hasContent(pieces[0]);
    const trails = hasContent(pieces[last]);
    if (last > 1 && !trails) pieces[last - 1] += ` ${pieces.pop()}`;
    if (last === 1) parts.push({ text: pieces.join(' ').replace(/\s+/g, ' '), meal: c.marks[0].meal });
    else if (opens && !trails) {
      // "a colazione uova riso pranzo pollo pranzo": dal secondo in poi i pasti chiudono il loro pezzo.
      pieces.forEach((piece, i) => {
        if (i !== 1) return parts.push({ text: piece, meal: i ? c.marks[i].meal : null });
        const split = splitLastItem(piece);
        if (split) parts.push({ text: split[0], meal: c.marks[0].meal }, { text: split[1], meal: c.marks[1].meal });
        else parts.push({ text: piece, meal: null });
      });
    } else {
      pieces.forEach((piece, i) => {
        let meal: MealKey | null;
        if (opens) meal = i === 0 ? null : c.marks[i - 1].meal;
        else if (!trails) meal = c.marks[i]?.meal ?? null;
        else meal = i === 0 ? c.marks[0].meal : i === last ? c.marks[last - 1].meal : null;
        parts.push({ text: piece, meal });
      });
    }
    previous = c.marks[last - 1].meal;
    previousOpens = last === 1 ? opens : trails;
  });
  const out: MealPart[] = [];
  for (const p of parts) {
    const clean = trimPart(p.text.replace(/\s+/g, ' '));
    const before = out[out.length - 1];
    if (!hasContent(clean)) {
      if (before && (words(clean).some(isStateWord) || /\bal\s+forno\b/.test(normalize(clean)))) before.text += ` ${clean}`;
      continue;
    }
    if (before && before.meal === p.meal) before.text += `, ${clean}`;
    else out.push({ text: clean, meal: p.meal });
  }
  return out.length ? out : whole;
}
