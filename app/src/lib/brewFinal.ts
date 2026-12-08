// The settings one brew was really made with — one place, used by «أعدها», the experiment view and saving an experiment.
import type { Brew, Recipe, Version } from './supabase';
import { sameParams, type RecipeParams } from '../domain/recipe';
import { derive, withIceShare } from '../domain/brew';
import { withCup } from '../domain/refEngine';

export type BrewedSnap = { mode?: 'hot' | 'iced'; doseG?: number; brewWaterMl?: number; iceG?: number; grindSize?: number; derived?: boolean; params?: RecipeParams };
export interface BrewFinal {
  recipe: Recipe; version: Version; params: RecipeParams;
  /** brewed exactly as the recipe is written now (its xBloom link can be used as is) */
  asRecipe: boolean;
  /** an older brew that did not record everything: rebuilt from what it did record */
  partial: boolean;
}

export function brewFinal(d: { brews: Brew[]; recipes: Recipe[]; versions: Version[] }, brewId: string): BrewFinal | null {
  const b = d.brews.find(x => x.id === brewId); if (!b) return null;
  const recipe = d.recipes.find(x => x.id === b.recipe_id), version = d.versions.find(x => x.id === b.recipe_version_id);
  if (!recipe || !version) return null;
  const br = (b.equipment_snapshot as { brewed?: BrewedSnap } | null)?.brewed;
  const current = recipe.current_version_id === version.id;
  if (br?.params) return { recipe, version, params: br.params, asRecipe: current && sameParams(br.params, version.params), partial: false };
  if (br && br.derived === false) return { recipe, version, params: version.params, asRecipe: current, partial: false };
  // older brew: rebuilt from the recorded mode / amounts / grind
  let p = derive(version.params, { mode: br?.mode ?? version.params.mode, ...(br?.doseG ? { doseG: br.doseG } : {}) });
  if (br?.brewWaterMl) { const cup = br.brewWaterMl + (p.mode === 'iced' ? br.iceG ?? 0 : 0); p = withCup(p, cup); if (p.mode === 'iced' && br.iceG != null && cup > 0) p = withIceShare(p, br.iceG / cup, true); }
  if (br?.grindSize) p = { ...p, grindSize: br.grindSize };
  return { recipe, version, params: p, asRecipe: false, partial: true };
}
