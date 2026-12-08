import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL as string,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string,
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } },
);

// ───────── row types (subset of columns the UI uses) ─────────
export interface Profile { id: string; display_name: string; avatar: string }
export interface Member { household_id: string; user_id: string; role: 'owner' | 'member'; can_manage_integration: boolean }
export interface Household { id: string; name: string; created_by: string; max_members: number }
export interface Equipment { id: string; household_id: string; name: string; device: string; dripper: string; filter: string | null; water: string | null; server: string | null; mug: string | null; is_default: boolean; revision: number }
export interface Coffee {
  id: string; household_id: string; name: string; roaster: string | null; country: string | null; region: string | null; farm: string | null;
  variety: string | null; process: string | null; roast_level: string | null; altitude: string | null; flavor_notes: string[];
  field_sources: Record<string, string>; source_url: string | null; photo_paths: string[]; archived_at: string | null; revision: number;
  created_by: string | null; updated_by: string | null; created_at: string; updated_at: string;
}
export interface Lot { id: string; household_id: string; coffee_id: string; roast_date: string | null; bag_weight_g: number | null; remaining_g: number | null; archived_at: string | null; created_by: string | null; created_at: string; updated_at: string; updated_by: string | null }
export interface Movement { id: string; lot_id: string; kind: string; delta_g: number; brew_session_id: string | null; note: string | null; created_by: string | null; created_at: string }
export interface Recipe {
  id: string; household_id: string; title: string; coffee_id: string | null; kind: 'structured' | 'link_only'; source_type: string;
  source_url: string | null; source_url_norm: string | null; source_label: string | null; mode: 'hot' | 'iced' | null; tags: string[]; notes: string | null;
  parent_recipe_id: string | null; current_version_id: string | null; archived_at: string | null; revision: number; in_library?: boolean;
  created_by: string | null; updated_by: string | null; created_at: string; updated_at: string;
}
export interface Version { id: string; recipe_id: string; version_no: number; params: import('../domain/recipe').RecipeParams; fingerprint: string; goal: string | null; explanation: string | null; change_summary: string | null; equipment_snapshot: unknown; created_by: string | null; created_at: string }
export interface Favorite { user_id: string; recipe_id: string }
export interface Brew { id: string; household_id: string; recipe_id: string; recipe_version_id: string; lot_id: string | null; dose_g: number; status: 'pending' | 'brewed' | 'cancelled'; confirmed_at: string | null; confirmed_by: string | null; created_by: string | null; created_at: string; equipment_snapshot?: unknown }
export interface Tasting { id: string; brew_session_id: string; user_id: string; verdict: 'great' | 'ok' | 'needs_work'; descriptors: string[]; stars: number | null; note: string | null; created_at: string; updated_at: string }
