import type { AppData, Food, Habit, MealKey } from '../types';
import { fixImportedPortions } from './importedPortions';

export interface HabitsFile {
  kind: 'nutritrack-abituali';
  version: 1;
  foods: Food[];
  habits: Partial<Record<MealKey, Habit[]>>;
}

/** Verifica che il JSON importato abbia la struttura valida di un file Abituali. */
export function isHabitsFile(x: unknown): x is HabitsFile {
  if (typeof x !== 'object' || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    o.kind === 'nutritrack-abituali' &&
    o.version === 1 &&
    Array.isArray(o.foods) &&
    typeof o.habits === 'object' &&
    o.habits !== null &&
    !Array.isArray(o.habits)
  );
}

/** Unisce gli alimenti mancanti per id e sostituisce gli abituali dei soli pasti presenti nel file. */
export function mergeHabits(d: AppData, f: HabitsFile): { data: AppData; addedFoods: number; habitCount: number } {
  const existingIds = new Set(d.foods.map((food) => food.id));
  const added: Food[] = [];
  for (const food of f.foods) {
    if (!existingIds.has(food.id)) {
      existingIds.add(food.id);
      added.push(food);
    }
  }
  const habitCount = Object.values(f.habits).reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0);
  return {
    data: fixImportedPortions({
      ...d,
      foods: [...d.foods, ...added],
      habits: { ...d.habits, ...f.habits },
    }),
    addedFoods: added.length,
    habitCount,
  };
}
