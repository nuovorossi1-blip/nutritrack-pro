import { describe, expect, it } from 'vitest';
import { BASE_FOODS } from '../src/data/baseFoods';
import { parseFoodText, splitMeals } from '../src/lib/parser';

describe('difetti trovati nella rilettura', () => {
  it('la virgola decimale non spezza il peso', () => {
    const list = parseFoodText('0,5 kg di pollo a pranzo', BASE_FOODS);
    expect(list).toHaveLength(1);
    expect(list[0].portion).toMatchObject({ mode: 'grams', qty: 500 });
    expect(parseFoodText('80 g di pasta, 2 uova', BASE_FOODS)).toHaveLength(2);
    expect(parseFoodText('pasta 80,2 uova', BASE_FOODS).length).toBeGreaterThan(0);
  });
  it('"al forno" in coda resta al pollo', () => {
    const parts = splitMeals('2 uova a colazione, 200 g pollo a pranzo, al forno');
    expect(parts.map((p) => p.meal)).toEqual(['colazione', 'pranzo']);
    expect(parseFoodText(parts[1].text, BASE_FOODS)[0]).toMatchObject({ stateGiven: true, portion: { cooked: true, qty: 200 } });
  });
  it('due pasti senza confine: nessun pasto indovinato', () => {
    const input = 'a colazione 2 uova e 60 g di riso a pranzo';
    const parts = splitMeals(input);
    expect(parts).toHaveLength(1);
    expect(parts[0].meal).toBeNull();
    expect(parts[0].text).not.toBe(input);
  });
});
