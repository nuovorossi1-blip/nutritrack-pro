import { describe, expect, it } from 'vitest';
import { loneQuantities, splitMeals } from '../src/lib/parser';
import { foodRequests } from '../src/lib/foodChoices';
import { BASE_FOODS } from '../src/data/baseFoods';

// Un numero detto senza alimento ("80 due uova") va chiesto, non buttato.
describe('quantita\' senza alimento', () => {
  const n = (value: number) => ({ value, grams: false });
  const g = (value: number) => ({ value, grams: true });

  it.each([
    ['80 due uova', [n(80)]],
    ['80 g due uova', [g(80)]],
    ['80 g di due uova', [g(80)]],
    ['80 g, due uova', [g(80)]],
    ['due uova 80 g', [g(80)]],
    ['2 uova 80 g a colazione', [g(80)]],
    ['una mela 150 g', [g(150)]],
  ])('chiede: %s', (text, expected) => {
    expect(loneQuantities(text, BASE_FOODS)).toEqual(expected);
  });

  it.each([
    '80 g di albumi due uova', 'una mela', '2 uova', 'pasta 80 g', 'pasta, 80 g', '80 g a pranzo pasta', '2 da 125 g di yogurt',
    '2 fette 100 g di pollo', 'alle 8 2 uova', 'yogurt greco 0', '80 g di lasagne e 2 uova', '80 g di lasagne due uova',
    'lasagne, 80 g', 'lasagne 80 g', '2 uova lasagne 80 g', 'una mela da 150 g', '2 fette di pane da 50 g', 'due 2 uova', '60 g di riso e 200 g di pollo', '0,5 kg di pollo',
  ])('non chiede: %s', (text) => {
    expect(loneQuantities(text, BASE_FOODS)).toEqual([]);
  });

  it('frase vera con due pasti: solo 80, a colazione', () => {
    const parts = splitMeals('ho mangiato a colazione 80 due uova 60 g di riso crudo pranzo 200 g di pollo crudo pranzo');
    const lone = parts.flatMap((p) => loneQuantities(p.text, BASE_FOODS).map((q) => ({ ...q, meal: p.meal })));
    expect(lone).toEqual([{ value: 80, grams: false, meal: 'colazione' }]);
  });

  it('scelta a voce: il numero solo resta senza nome', () => {
    const expected = [{ query: '', grams: 80 }, { query: 'uova', pieces: 2 }];
    expect(foodRequests('80 g due uova', BASE_FOODS)).toEqual(expected);
    expect(foodRequests('80 due uova', BASE_FOODS)).toEqual(expected);
    expect(foodRequests('pasta 80 g', BASE_FOODS)).toEqual([{ query: 'pasta', grams: 80 }]);
  });
});
