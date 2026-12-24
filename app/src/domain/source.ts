// Where a recipe came from (one source each), and whether it is the roaster's original for its coffee.
// The source is kept in recipes.source_label (one of SRC_LABEL) once chosen; before that it is read from how the recipe
// was added. «الأصلية» is a hidden tag: a coffee can have several (two from the roaster, or one hot and one iced).
import type { Recipe } from '../lib/supabase';

export type SrcKey = 'xbloom' | 'rashf' | 'sulala' | 'roaster' | 'chatgpt' | 'lab' | 'self';
export const SRC_LABEL: Record<SrcKey, string> = { xbloom: 'xBloom', rashf: 'رشف', sulala: 'سلالة', roaster: 'موقع المحمصة', chatgpt: 'ChatGPT', lab: 'المعمل', self: 'بنفسي' };
export const SRC_KEYS = Object.keys(SRC_LABEL) as SrcKey[];
export const ORIGINAL_TAG = '·original';
/** the roaster's original needs no name: the seal is its name, everywhere */
export const ORIGINAL_NAME = 'الأصلية';
/** tags the person sees and edits (the hidden ones stay as they are) */
export const shownTags = (tags: string[]) => tags.filter(t => !t.startsWith('·'));
export const isOriginal = (r: Pick<Recipe, 'tags'>) => r.tags?.includes(ORIGINAL_TAG) ?? false;

const host = (u?: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, '').toLowerCase() : ''; } catch { return ''; } };

type R = Pick<Recipe, 'source_label' | 'source_type' | 'source_url' | 'parent_recipe_id'>;
/** the source, and whether the recipe was changed from it (then it is «مبنية على …») */
export function sourceOf(r: R, byId?: (id: string) => R | undefined, depth = 0): { key: SrcKey; derived: boolean } {
  const chosen = SRC_KEYS.find(k => SRC_LABEL[k] === (r.source_label === 'المختبر' ? SRC_LABEL.lab : r.source_label))   /* its older name */;
  if (chosen) return { key: chosen, derived: false };
  const h = host(r.source_url);
  if (/xbloom\.com$/.test(h) || r.source_type === 'xbloom_import') return { key: 'xbloom', derived: false };
  if (/rashf|rshf|رشف/.test(h)) return { key: 'rashf', derived: false };
  if (/sulala|slala|سلالة/.test(h)) return { key: 'sulala', derived: false };
  if (r.source_type === 'paste_json' || r.source_type === 'paste_text' || r.source_type === 'ai') return { key: 'chatgpt', derived: false };
  if (/مبتكرة|مقترح/.test(r.source_label ?? '')) return { key: 'lab', derived: false };
  if (r.source_type === 'fork' && r.parent_recipe_id && byId && depth < 6) {
    const p = byId(r.parent_recipe_id);
    if (p) { const s = sourceOf(p, byId, depth + 1); return s.key === 'self' ? s : { key: s.key, derived: true }; }
  }
  return { key: 'self', derived: false };
}
/** «xBloom» / «مبنية على xBloom»; nothing for one made by hand (the usual case, so it stays quiet) */
export function sourceWord(s: { key: SrcKey; derived: boolean }): string {
  if (s.key === 'self') return '';
  return `${s.derived ? 'مبنية على ' : ''}${SRC_LABEL[s.key]}`;
}
