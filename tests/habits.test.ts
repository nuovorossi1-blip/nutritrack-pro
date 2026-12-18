import { describe, expect, it } from 'vitest';
import { isHabitsFile, mergeHabits, type HabitsFile } from '../src/lib/habits';
import type { AppData, Food } from '../src/types';

const sampleFood = (id: string, name: string): Food => ({
  id,
  name,
  kcal: 100,
  pro: 10,
  carbs: 10,
  fats: 2,
  source: 'personale',
});

const baseData = (): AppData => ({
  version: 1,
  goals: { kcal: 2000, pro: 150, carbs: 200, fats: 60 },
  days: {
    '2026-12-18': {
      colazione: [
        {
          id: 'it1',
          foodId: 'old1',
          name: 'Avena',
          grams: 50,
          mode: 'grams',
          qty: 50,
          cooked: false,
          label: '50g',
          addedAt: '2026-12-18T08:00:00.000Z',
          kcal: 180,
          pro: 6,
          carbs: 30,
          fats: 3,
        },
      ],
      pranzo: [],
      cena: [],
      spuntini: [],
    },
  },
  foods: [sampleFood('old1', 'Avena vecchia')],
  dark: true,
  profile: {
    name: 'Mario',
    sex: 'M',
    age: 30,
    weight: 75,
    height: 178,
    activity: 'moderato',
  },
  habits: {
    colazione: [{ foodId: 'old1', mode: 'grams', qty: 40 }],
    cena: [{ foodId: 'old1', mode: 'grams', qty: 60 }],
  },
});

describe('abituali: validazione e merge', () => {
  it('isHabitsFile vero per file valido, falso per {} e per backup AppData', () => {
    const valid: HabitsFile = {
      kind: 'nutritrack-abituali',
      version: 1,
      foods: [sampleFood('h1', 'Yogurt')],
      habits: { colazione: [{ foodId: 'h1', mode: 'grams', qty: 150 }] },
    };
    expect(isHabitsFile(valid)).toBe(true);
    expect(isHabitsFile({})).toBe(false);
    expect(isHabitsFile(baseData())).toBe(false);
    expect(isHabitsFile(null)).toBe(false);
  });

  it('mergeHabits non duplica un alimento con id gia presente e aggiunge quello nuovo', () => {
    const d = baseData();
    const file: HabitsFile = {
      kind: 'nutritrack-abituali',
      version: 1,
      foods: [sampleFood('old1', 'Avena nuova ignorata'), sampleFood('new1', 'Albume')],
      habits: { colazione: [{ foodId: 'new1', mode: 'grams', qty: 200 }] },
    };
    const res = mergeHabits(d, file);
    expect(res.addedFoods).toBe(1);
    expect(res.habitCount).toBe(1);
    expect(res.data.foods.map((f) => f.id)).toEqual(['old1', 'new1']);
    expect(res.data.foods[0].name).toBe('Avena vecchia');
  });

  it('mergeHabits lascia days, goals, profile identici e sostituisce solo i pasti presenti nel file', () => {
    const d = baseData();
    const file: HabitsFile = {
      kind: 'nutritrack-abituali',
      version: 1,
      foods: [sampleFood('new1', 'Albume'), sampleFood('new2', 'Pollo')],
      habits: {
        colazione: [{ foodId: 'new1', mode: 'grams', qty: 150 }],
        pranzo: [
          { foodId: 'new2', mode: 'grams', qty: 180 },
          { foodId: 'old1', mode: 'grams', qty: 80 },
        ],
      },
    };
    const res = mergeHabits(d, file);
    expect(res.data).not.toBe(d);
    expect(res.data.days).toEqual(d.days);
    expect(res.data.goals).toEqual(d.goals);
    expect(res.data.profile).toEqual(d.profile);
    expect(res.data.habits).toEqual({
      colazione: [{ foodId: 'new1', mode: 'grams', qty: 150 }],
      pranzo: [
        { foodId: 'new2', mode: 'grams', qty: 180 },
        { foodId: 'old1', mode: 'grams', qty: 80 },
      ],
      cena: [{ foodId: 'old1', mode: 'grams', qty: 60 }],
    });
    expect(res.habitCount).toBe(3);
  });
});
