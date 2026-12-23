import type { AppData, Food, Habit, MealKey } from '../types';

interface ImportedPortion { g: number; unit: string; plural: string; aliases?: string[]; /** Grammi di un pezzo nell'importazione, se diversi da g. */ importedG?: number }

const piece = (g: number, ...aliases: string[]): ImportedPortion => ({ g, unit: 'pezzo', plural: 'pezzi', ...(aliases.length ? { aliases } : {}) });
const fruit = (g: number, ...aliases: string[]): ImportedPortion => ({ g, unit: 'frutto', plural: 'frutti', ...(aliases.length ? { aliases } : {}) });

/** Peso di un pezzo degli alimenti importati, che arrivano senza porzione. */
export const IMPORTED_PORTIONS: Record<string, ImportedPortion> = {
  'yazio-fette-biscottate': { g: 7, unit: 'fetta', plural: 'fette', aliases: ['fetta biscottata'] },
  'yazio-fette-biscottate-integrali': { g: 7, importedG: 8, unit: 'fetta', plural: 'fette', aliases: ['fetta biscottata integrale'] },
  'yazio-uova': { g: 55, unit: 'uovo', plural: 'uova', aliases: ['uovo'] },
  'yazio-uovo-bollito': { g: 60, unit: 'uovo', plural: 'uova', aliases: ['uova bollite', 'uovo sodo', 'uova sode'] },
  'yazio-gocciole': { g: 12, unit: 'biscotto', plural: 'biscotti', aliases: ['gocciola'] },
  'yazio-cornetto': piece(75, 'cornetti'),
  'yazio-salatini': { g: 25, unit: 'pacchetto', plural: 'pacchetti' },
  'yazio-pizza-margherita': { g: 350, unit: 'pizza', plural: 'pizze', aliases: ['pizze margherita'] },
  'yazio-albicocca': fruit(35, 'albicocche'),
  'yazio-mandarino': fruit(76, 'mandarini'),
  'yazio-pesca-noce': fruit(150, 'pesche noci'),
  'yazio-prugna': fruit(66, 'prugne'),
  'yazio-ciliegie': fruit(8, 'ciliegia'),
  'yazio-mirtilli': piece(2),
  'yazio-noci-essiccate': piece(5),
  'yazio-mandorle': piece(1),
  'yazio-cetriolo': piece(301, 'cetrioli'),
  'yazio-anguria': { g: 286, unit: 'fetta', plural: 'fette' },
  'yazio-pane-di-frumento-integrale': { g: 46, unit: 'fetta', plural: 'fette' },
  common_orange: fruit(184, 'arance'),
  common_peach: fruit(150, 'pesche'),
  common_kiwi: fruit(69),
  common_pear: fruit(178, 'pere'),
  common_strawberry: fruit(12, 'fragola'),
};

/** Alimenti importati che si pesano davvero a crudo: tengono lo stato di preparazione. */
const KEEP_RAW = new Set(['yazio-uova', 'yazio-pasta-di-semola-di-grano-duro', 'yazio-petto-di-pollo-crudo', 'yazio-hamburger-di-tacchino']);

function fixFood(food: Food): Food {
  let out = food;
  const p = Object.prototype.hasOwnProperty.call(IMPORTED_PORTIONS, food.id) ? IMPORTED_PORTIONS[food.id] : undefined;
  if (p && !out.pieceWeight) {
    out = { ...out, pieceWeight: p.g, servingGrams: p.g, servingUnits: 1, unitName: out.unitName || p.unit, unitPlural: out.unitPlural || p.plural, pieceWeightEstimated: false };
  }
  const missing = (p?.aliases || []).filter((a) => !(out.aliases || []).includes(a));
  if (missing.length) out = { ...out, aliases: [...(out.aliases || []), ...missing] };
  if (out.id.startsWith('yazio-') && out.preparation === 'raw' && !KEEP_RAW.has(out.id)) {
    const { preparation: _, ...rest } = out;
    out = rest;
  }
  return out;
}

/** Completa porzioni, alias e abituali degli alimenti importati. Senza modifiche restituisce lo stesso oggetto. */
export function fixImportedPortions(d: AppData): AppData {
  let changed = false;
  const foods = d.foods.map((food) => {
    const out = fixFood(food);
    if (out !== food) changed = true;
    return out;
  });

  const weights = new Map(foods.map((f) => [f.id, f.pieceWeight]));
  const fixHabit = (h: Habit): Habit => {
    // common_*: se l'utente cancella la sua copia resta quella del catalogo, senza peso del pezzo.
    if (h.foodId.startsWith('common_') || h.mode !== 'grams' || !Object.prototype.hasOwnProperty.call(IMPORTED_PORTIONS, h.foodId)) return h;
    const { g, importedG } = IMPORTED_PORTIONS[h.foodId];
    const count = h.qty === importedG ? 1 : h.qty / g;
    if (weights.get(h.foodId) !== g || !Number.isInteger(count) || count < 1) return h;
    changed = true;
    return { ...h, mode: 'pieces', qty: count };
  };
  let habits = d.habits;
  if (d.habits) {
    habits = { ...d.habits };
    for (const meal of Object.keys(habits) as MealKey[]) habits[meal] = habits[meal]?.map(fixHabit);
  }

  return changed ? { ...d, foods, ...(habits ? { habits } : {}) } : d;
}
