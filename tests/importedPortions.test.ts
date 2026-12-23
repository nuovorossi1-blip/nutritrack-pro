import { describe, expect, it } from 'vitest';
import type { AppData, Food } from '../src/types';
import { fixImportedPortions, IMPORTED_PORTIONS } from '../src/lib/importedPortions';
import { mergeHabits, type HabitsFile } from '../src/lib/habits';
import { recognitionFoods } from '../src/lib/savedFoodRecognition';
import { parseFoodText, unknownWords } from '../src/lib/parser';
import { foodRequests, matchingFoods } from '../src/lib/foodChoices';
import { buildItem } from '../src/lib/nutrition';
import { BASE_FOODS } from '../src/data/baseFoods';

// Come arrivano dall'importazione: senza porzione e marcati "a crudo".
const food = (id: string, name: string, kcal: number): Food => ({ id, name, kcal, pro: 10, carbs: 50, fats: 5, source: 'personale', preparation: 'raw' });
const rusks = food('yazio-fette-biscottate', 'Fette biscottate', 425);
const eggs = food('yazio-uova', 'Uova', 140);
const gocciole = food('yazio-gocciole', 'Gocciole', 480);
const rice = food('yazio-riso', 'Riso', 350);
const pasta = food('yazio-pasta-di-semola-di-grano-duro', 'Pasta', 350);

const imported = (): AppData => ({
  version: 1, dark: true, days: {}, goals: { kcal: 2000, pro: 100, carbs: 250, fats: 70 },
  foods: [rusks, eggs, gocciole, rice, pasta],
  habits: { colazione: [{ foodId: rusks.id, mode: 'grams', qty: 28 }] },
});
const fixed = () => fixImportedPortions(imported());
const parse = (text: string) => parseFoodText(text, recognitionFoods(fixed()));

describe('porzioni degli alimenti importati', () => {
  it('"4 fette biscottate" sono 4 pezzi da 7 g', () => {
    const text = '4 fette biscottate a colazione';
    const [entry] = parse(text);
    expect(entry.portion).toMatchObject({ mode: 'pieces', qty: 4 });
    const item = buildItem(entry.food, entry.portion);
    expect(item).toMatchObject({ foodId: rusks.id, grams: 28, kcal: 119 });
    expect(item.label).toBe('4 fette (28g)');
    expect(item.label).not.toContain('a crudo');
    expect(unknownWords(text, recognitionFoods(fixed()))).toEqual([]);
  });
  it('singolare, grammi espliciti, uova e gocciole', () => {
    const one = parse('una fetta biscottata a colazione')[0];
    expect(one.portion).toMatchObject({ mode: 'pieces', qty: 1 });
    expect(buildItem(one.food, one.portion).grams).toBe(7);
    expect(parse('28 g di fette biscottate')[0].portion).toMatchObject({ mode: 'grams', qty: 28 });
    const two = parse('2 uova')[0];
    expect(buildItem(two.food, two.portion).grams).toBe(110);
    const three = parse('3 gocciole')[0];
    expect(buildItem(three.food, three.portion).grams).toBe(36);
  });
  it('senza peso del pezzo un numero piccolo non diventa grammi', () => {
    const [entry] = parse('2 riso');
    expect(entry.portion.qty).toBe(0);
    expect(entry.qtyGiven).toBe(false);
    expect(parse('pasta 80')[0].portion).toMatchObject({ mode: 'grams', qty: 80 });
  });
  it('idempotente, stesso oggetto se non cambia, days intatto', () => {
    const before = imported();
    const after = fixImportedPortions(before);
    expect(after.days).toBe(before.days);
    expect(after.goals).toBe(before.goals);
    expect(fixImportedPortions(after)).toBe(after);
    const empty: AppData = { ...before, foods: [], habits: undefined };
    expect(fixImportedPortions(empty)).toBe(empty);
  });
  it('lo stato "a crudo" resta solo dove serve', () => {
    const [a, b, , d, e] = fixed().foods;
    expect('preparation' in a).toBe(false);
    expect('preparation' in d).toBe(false);
    expect(b.preparation).toBe('raw');
    expect(e.preparation).toBe('raw');
  });
  it('peso personalizzato conservato e abituale in grammi non convertito', () => {
    const d = fixImportedPortions({ ...imported(), foods: [{ ...rusks, pieceWeight: 9, unitName: 'pezzo' }] });
    expect(d.foods[0]).toMatchObject({ pieceWeight: 9, unitName: 'pezzo', aliases: ['fetta biscottata'] });
    expect(d.foods[0].unitPlural).toBeUndefined();
    expect(d.habits!.colazione).toEqual([{ foodId: rusks.id, mode: 'grams', qty: 28 }]);
  });
  it('abituale di 28 g diventa 4 pezzi, anche da mergeHabits su dati gia importati', () => {
    expect(fixed().habits!.colazione).toEqual([{ foodId: rusks.id, mode: 'pieces', qty: 4 }]);
    const file: HabitsFile = { kind: 'nutritrack-abituali', version: 1, foods: [rusks], habits: imported().habits! };
    const res = mergeHabits(imported(), file);
    expect(res).toMatchObject({ addedFoods: 0, habitCount: 1 });
    expect(res.data.foods[0].pieceWeight).toBe(IMPORTED_PORTIONS[rusks.id].g);
    expect(res.data.habits!.colazione).toEqual([{ foodId: rusks.id, mode: 'pieces', qty: 4 }]);
  });
  it('fette integrali: 7 g, e l\'abituale importato di 8 g vale 1 fetta', () => {
    const whole = food('yazio-fette-biscottate-integrali', 'Fette biscottate integrali', 400);
    const d = fixImportedPortions({ ...imported(), foods: [whole], habits: { colazione: [{ foodId: whole.id, mode: 'grams', qty: 8 }] } });
    expect(d.habits!.colazione).toEqual([{ foodId: whole.id, mode: 'pieces', qty: 1 }]);
    const [entry] = parseFoodText('2 fette biscottate integrali', recognitionFoods(d));
    expect(buildItem(entry.food, entry.portion)).toMatchObject({ foodId: whole.id, grams: 14 });
  });
  it('la frutta del catalogo resta in grammi negli abituali (mai 0 kcal)', () => {
    const orange = { ...BASE_FOODS.find((f) => f.id === 'common_orange')! };
    const d = fixImportedPortions({ ...imported(), foods: [orange], habits: { colazione: [{ foodId: orange.id, mode: 'grams', qty: 184 }] } });
    expect(d.foods[0].pieceWeight).toBe(184);
    expect(d.habits!.colazione).toEqual([{ foodId: orange.id, mode: 'grams', qty: 184 }]);
  });
  it('ricerca con parole di unita e dettatura', () => {
    expect(matchingFoods('fette di pane integrale', BASE_FOODS).map((f) => f.name)).toContain('Pane integrale');
    expect(foodRequests('un po di pasta', BASE_FOODS)[0].pieces).toBeUndefined();
    expect(foodRequests("un po' di pasta", BASE_FOODS)[0].pieces).toBeUndefined();
    expect(foodRequests('una fetta biscottata', BASE_FOODS)[0].pieces).toBe(1);
  });
});
