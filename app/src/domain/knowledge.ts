// The knowledge shelf: published recipes the engine may learn from, kept apart from «وصفاتنا».
// Nothing here is shown in the library or counted as a saved recipe; it only feeds rankReferences / baseFor.
//
// Every entry was read from a public page or a public xBloom share link (see knowledge.json: page + link).
// Rules kept by this file:
//  - a recipe is attributed to a roaster only when the roaster published it (or a site states it is roaster-approved — then `via` names that site);
//  - only what the source says is stored: missing coffee traits stay missing, an iced recipe with no published ice keeps iceKnown = false;
//  - Studio + Omni Dripper 2 → every number usable; another dripper → grind is not used;
//  - one roaster template reused for several coffees counts once in a blend (template).
import data from './knowledge.json';
import type { RefCoffee, RefKind, RefRecipe } from './refEngine';
import type { RecipeParams } from './recipe';

interface Src { by: string; kind: RefKind; via?: string }
export const SHELF_SOURCES: Record<string, Src> = {
  '12c': { by: 'Twelve Cups', kind: 'roaster' },                                      // links on the roaster's own product pages
  w: { by: 'محمصة دبليو', kind: 'indirect', via: 'عبر موقع كاف (caf-xbloom.com) — مصدر غير مباشر، لم يُتحقق من اعتماد المحمصة لها' },   // lower weight until verified
  rashf: { by: 'رشف', kind: 'community' },                                            // published; not necessarily approved by the roaster
};

type Raw = { coffees: Record<string, RefCoffee & { page: string; page2?: string }>; refs: { id: string; title: string; coffee: string; src: string; link: string; dripper: 'omni_dripper_2' | 'other'; iceKnown: boolean; params: RecipeParams }[] };
const D = data as unknown as Raw;

export function shelf(): { coffees: RefCoffee[]; recipes: RefRecipe[] } {
  const coffees: RefCoffee[] = Object.entries(D.coffees).map(([id, c]) => ({ ...c, id, source_url: c.page }));
  const recipes: RefRecipe[] = D.refs.map(r => {
    const s = SHELF_SOURCES[r.src];
    return {
      id: r.id, title: r.title, coffee_id: r.coffee, source_type: 'shelf', source_label: s.by, source_url: r.link, created_by: null,
      params: r.params, kind: s.kind,
      shelf: { by: s.by, via: s.via, page: D.coffees[r.coffee].page, link: r.link, dripper: r.dripper, iceKnown: r.iceKnown, template: `${r.src}-${r.params.mode}` },
    };
  });
  return { coffees, recipes };
}
