import { describe, expect, it } from 'vitest';
import { needsStateCheck, parseFoodText, splitMeals, unknownWords } from '../src/lib/parser';
import { foodRequests } from '../src/lib/foodChoices';
import { BASE_FOODS } from '../src/data/baseFoods';

const split = (text: string) => splitMeals(text).map((p) => [p.meal, p.text]);
const parse = (text: string) => parseFoodText(text, BASE_FOODS);

describe("piu' pasti nella stessa frase", () => {
  it.each([
    ['2 uova a colazione poi 60 grammi riso a pranzo 2 fette di pollo a cena', [['colazione', '2 uova'], ['pranzo', '60 grammi riso'], ['cena', '2 fette di pollo']]],
    ['a pranzo 60 g di riso e a cena 200 g di pollo', [['pranzo', '60 g di riso'], ['cena', '200 g di pollo']]],
    ['a colazione 2 uova poi 60 g di riso a pranzo', [['colazione', '2 uova'], ['pranzo', '60 g di riso']]],
    ['2 uova a colazione, 200 g di pollo a cena e una mela', [['colazione', '2 uova'], ['cena', '200 g di pollo e una mela']]],
    ['Oggi ho mangiato, A COLAZIONE un caffè, Per Pranzo però 80g di pasta', [['colazione', 'un caffè'], ['pranzo', 'però 80g di pasta']]],
    ['2 uova a colazione e 30 g di mandorle a merenda', [['colazione', '2 uova'], ['spuntini', '30 g di mandorle']]],
    ['0,5 kg di pollo a pranzo 1.5 mele a cena', [['pranzo', '0,5 kg di pollo'], ['cena', '1.5 mele']]],
    ['a colazione 2 uova a pranzo 80g pasta e 150g pollo cotto', [['colazione', '2 uova'], ['pranzo', '80g pasta e 150g pollo cotto']]],
    ['2 uova a colazione 60g riso a pranzo 1 banana', [['colazione', '2 uova'], [null, '60g riso'], ['pranzo', '1 banana']]],
    ['a colazione 2 uova a cena 1 pizza tonno e cipolle', [['colazione', '2 uova'], ['cena', '1 pizza tonno e cipolle']]],
    ['80g riso crudo a pranzo e 200g riso cotto a cena', [['pranzo', '80g riso crudo'], ['cena', '200g riso cotto']]],
    ['60 g riso crudo a pranzo e poi 200 g pollo crudo e poi spuntino 1 mela', [['pranzo', '60 g riso crudo, 200 g pollo crudo'], ['spuntini', '1 mela']]],
    ['60 g riso crudo pranzo e poi 200 g pollo crudo e poi spuntino 1 mela', [['pranzo', '60 g riso crudo, 200 g pollo crudo'], ['spuntini', '1 mela']]],
    ['2 uova a colazione 80 g pasta a pranzo cotta', [['colazione', '2 uova'], ['pranzo', '80 g pasta cotta']]],
    ['2 uova a colazione, 80 g pasta a pranzo, cotta', [['colazione', '2 uova'], ['pranzo', '80 g pasta cotta']]],
    ['2 uova a colazione poi riso poi pollo a pranzo', [['colazione', '2 uova'], ['pranzo', 'riso, pollo']]],
    ['ho mangiato, a colazione 2 uova, poi un caffè. A cena riso e a pranzo pollo', [['colazione', '2 uova, un caffè'], ['cena', 'riso'], ['pranzo', 'pollo']]],
    ['a colazione 2 uova e 60 g di riso a pranzo', [['colazione', '2 uova'], ['pranzo', '60 g di riso']]],
    ['ho mangiato a colazione 80 due uova 60 g di riso cotto pranzo 200 g di pollo crudo pranzo', [['colazione', '80 due uova'], ['pranzo', '60 g di riso cotto, 200 g di pollo crudo']]],
    ['ho mangiato a colazione 80 due uova 60 g di riso crudo pranzo 200 g di pollo crudo pranzo', [['colazione', '80 due uova'], ['pranzo', '60 g di riso crudo, 200 g di pollo crudo']]],
    ['a colazione 2 uova con 200 g di pollo a pranzo', [['colazione', '2 uova'], ['pranzo', '200 g di pollo']]],
    ['a colazione 2 uova, un caffè, riso a pranzo', [['colazione', '2 uova, un caffè'], ['pranzo', 'riso']]],
    ['a colazione 2 uova a pranzo', [[null, '2 uova']]],
  ])('%s', (text, expected) => {
    expect(split(text)).toEqual(expected);
  });

  it.each([
    '2 uova a colazione',
    '60 g riso a pranzo e poi 200 g pollo',
    '60 g riso a pranzo 2 fette di pollo',
    '2 uova a colazione e un caffè',
    '2 uova a colazione e un caffè a colazione',
    'pasta 80 g a pranzo cotta',
    'fettina di vitello pranzo 200 g cotta',
    'pasta a pranzo 80 g',
    'a pranzo 80 g di pasta e 2 uova',
  ])('resta intera: %s', (text) => {
    expect(splitMeals(text)).toEqual([{ text, meal: expect.any(String) }]);
  });

  it('lo stato crudo o cotto detto viene ricordato', () => {
    expect(parse('200 g di riso al forno')[0]).toMatchObject({ stateGiven: true, portion: { cooked: true } });
    expect(parse('220 g riso crude')[0]).toMatchObject({ stateGiven: true, portion: { cooked: false } });
    expect(parse('220 g riso')[0].stateGiven).toBe(false);
    expect(unknownWords('200 g di riso al forno e 80 g di pasta crude', BASE_FOODS)).toEqual([]);
  });

  it.each([
    ['220g riso', true],
    ['2 fette di pollo', true],
    ['80 g di pasta', false],
    ['220 g riso crudo', false],
    ['220 g riso cotto', false],
  ])('needsStateCheck %s', (text, expected) => {
    expect(needsStateCheck(parse(text)[0])).toBe(expected);
  });

  it('con piu\' quantita\' vale l\'ultima detta prima dell\'alimento', () => {
    expect(parse('80 due uova')).toMatchObject([{ portion: { mode: 'pieces', qty: 2 } }]);
    expect(parse('pasta 80 g')).toMatchObject([{ portion: { mode: 'grams', qty: 80, cooked: false } }]);
    expect(parse('pasta cotta 80 g')).toMatchObject([{ food: { id: 'common_pasta_cooked' }, portion: { mode: 'grams', qty: 80 } }]);
    expect(parse('2 fette di pollo')).toMatchObject([{ portion: { mode: 'pieces', qty: 2 } }]);
  });

  it('frase vera: ogni alimento con la sua quantita\'', () => {
    const got = splitMeals('ho mangiato a colazione 80 due uova 60 g di riso cotto pranzo 200 g di pollo crudo pranzo')
      .flatMap((p) => parse(p.text).map((e) => [p.meal, e.food.id, e.portion.qty, e.portion.cooked]));
    expect(got).toEqual([['colazione', 'f_egg', 2, false], ['pranzo', 'f11', 60, true], ['pranzo', 'f3', 200, false]]);
  });

  it('"poi" separa e non resta nel nome', () => {
    expect(foodRequests('uova poi', BASE_FOODS)).toEqual([{ query: 'uova' }]);
    expect(foodRequests('2 uova poi 60 g di riso', BASE_FOODS)).toEqual([{ query: 'uova', pieces: 2 }, { query: 'riso', grams: 60 }]);
  });
});
