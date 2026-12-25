import { supabase } from '@/lib/supabase';

export type SkillJunctionConfig =
  | { table: 'project_skills'; fkColumn: 'project_id' }
  | { table: 'blog_skills'; fkColumn: 'blog_post_id' }
  | { table: 'certificate_skills'; fkColumn: 'achievement_id' }
  | { table: 'experience_skills'; fkColumn: 'experience_id' };

function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message || '') : '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /does not exist|could not find the table/i.test(msg)
  );
}

/**
 * Loads linked skill names for an entity from its junction table.
 * Gracefully returns null if the Phase 3 junction table migration is not yet applied.
 */
export async function loadLinkedSkillNames(
  config: SkillJunctionConfig,
  entityId: string
): Promise<string[] | null> {
  if (!entityId) return [];
  const { data, error } = await supabase
    .from(config.table)
    .select('skill_id, skills(name)')
    .eq(config.fkColumn, entityId);

  if (error) {
    if (isMissingRelationError(error)) return null;
    console.warn(`[skillGraph] Failed to load ${config.table}:`, error.message);
    return null;
  }

  if (!Array.isArray(data)) return [];
  const names: string[] = [];
  for (const row of data as Array<{ skills?: { name?: string } | { name?: string }[] | null }>) {
    const rel = row.skills;
    if (Array.isArray(rel)) {
      for (const s of rel) {
        if (s?.name?.trim()) names.push(s.name.trim());
      }
    } else if (rel?.name?.trim()) {
      names.push(rel.name.trim());
    }
  }
  return Array.from(new Set(names));
}

/**
 * Synchronizes an entity's junction table rows to match `skillNames`
 * (case-insensitive match against `public.skills.name`). Does not drop
 * or alter any legacy text arrays (`tech_stack` / `tags`).
 */
export async function syncLinkedSkillsByName(
  config: SkillJunctionConfig,
  entityId: string,
  skillNames: string[]
): Promise<void> {
  if (!entityId) return;

  const { data: allSkills, error: skillsErr } = await supabase
    .from('skills')
    .select('id, name');
  if (skillsErr || !Array.isArray(allSkills)) return;

  const idByLowerName = new Map<string, string>();
  for (const row of allSkills as Array<{ id: string; name: string }>) {
    if (row.name?.trim()) {
      idByLowerName.set(row.name.trim().toLowerCase(), row.id);
    }
  }

  const desiredSkillIds = new Set<string>();
  for (const rawName of skillNames) {
    const id = idByLowerName.get(rawName.trim().toLowerCase());
    if (id) desiredSkillIds.add(id);
  }

  const { data: existingRows, error: existingErr } = await supabase
    .from(config.table)
    .select('skill_id')
    .eq(config.fkColumn, entityId);

  if (existingErr) {
    if (!isMissingRelationError(existingErr)) {
      console.warn(`[skillGraph] Failed to read ${config.table}:`, existingErr.message);
    }
    return;
  }

  const existingIds = new Set<string>(
    (existingRows as Array<{ skill_id: string }> | null)?.map((r) => r.skill_id) ?? []
  );

  const toDelete = Array.from(existingIds).filter((id) => !desiredSkillIds.has(id));
  const toInsert = Array.from(desiredSkillIds).filter((id) => !existingIds.has(id));

  if (toDelete.length > 0) {
    await supabase
      .from(config.table)
      .delete()
      .eq(config.fkColumn, entityId)
      .in('skill_id', toDelete);
  }

  if (toInsert.length > 0) {
    const rows = toInsert.map((skillId) => ({
      [config.fkColumn]: entityId,
      skill_id: skillId,
    }));
    await supabase
      .from(config.table)
      .upsert(rows, { onConflict: `${config.fkColumn},skill_id`, ignoreDuplicates: true });
  }
}
