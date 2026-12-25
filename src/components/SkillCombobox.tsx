import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { getErrorMessage, mapSkillRow, supabase, type Skill } from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { usePortfolio } from '@/context/PortfolioContext';

interface SkillComboboxProps {
  label?: string;
  selected: string[];
  onChange: (next: string[]) => void;
  defaultCategory?: string;
  placeholder?: string;
  helperText?: string;
}

export function SkillCombobox({
  label = 'Skills & Technologies',
  selected,
  onChange,
  defaultCategory = 'Engineering',
  placeholder = 'Search skills (e.g., Metasploit, Rust, Postgres)...',
  helperText,
}: SkillComboboxProps) {
  const { pushToast } = useComposer();
  const { refreshPortfolio } = usePortfolio();

  const [skills, setSkills] = useState<Skill[]>([]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const loadSkills = useCallback(async () => {
    const { data, error } = await supabase
      .from('skills')
      .select('*')
      .order('display_order', { ascending: true });
    if (!error && Array.isArray(data)) {
      setSkills(data.map((r) => mapSkillRow(r as Record<string, unknown>)));
    }
  }, []);

  useEffect(() => {
    void loadSkills();
  }, [loadSkills]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const selectedLowerSet = useMemo(
    () => new Set(selected.map((s) => s.trim().toLowerCase())),
    [selected]
  );

  const cleanQuery = query.trim();
  const lowerQuery = cleanQuery.toLowerCase();

  const matchingSkills = useMemo(() => {
    return skills
      .filter((s) => {
        if (selectedLowerSet.has(s.name.trim().toLowerCase())) return false;
        if (!lowerQuery) return true;
        return (
          s.name.toLowerCase().includes(lowerQuery) ||
          (s.category || '').toLowerCase().includes(lowerQuery)
        );
      })
      .slice(0, 10);
  }, [lowerQuery, selectedLowerSet, skills]);

  const hasExactExistingSkill = useMemo(
    () =>
      Boolean(cleanQuery) &&
      skills.some((s) => s.name.trim().toLowerCase() === lowerQuery),
    [cleanQuery, lowerQuery, skills]
  );

  const addSkillName = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (selectedLowerSet.has(trimmed.toLowerCase())) {
      setQuery('');
      return;
    }
    onChange([...selected, trimmed]);
    setQuery('');
  };

  const removeSkillName = (name: string) => {
    onChange(selected.filter((item) => item !== name));
  };

  const handleCreateAndAttach = async () => {
    if (!cleanQuery || creating) return;
    setCreating(true);
    try {
      const nextOrder = skills.length + 1;
      const { data, error } = await supabase
        .from('skills')
        .insert({
          name: cleanQuery,
          category: defaultCategory,
          is_visible: true,
          display_order: nextOrder,
          sort_order: nextOrder,
        })
        .select('*')
        .single();

      if (error) throw error;

      const created = mapSkillRow(data as Record<string, unknown>);
      setSkills((prev) => [...prev, created]);
      addSkillName(created.name);
      pushToast('success', `Added "${created.name}" to Skills and attached it.`);
      await refreshPortfolio();
    } catch (err) {
      pushToast('error', getErrorMessage(err, `Failed to create skill "${cleanQuery}".`));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div ref={containerRef} className="space-y-1.5">
      <label className="block text-xs text-zinc-600 dark:text-zinc-400">{label}</label>

      {/* Selected skill chips */}
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pb-1">
          {selected.map((name) => (
            <span
              key={name}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-800 dark:border-white/15 dark:bg-white/10 dark:text-zinc-200"
            >
              <span>{name}</span>
              <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() => removeSkillName(name)}
                className="text-zinc-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Search input + dropdown */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (matchingSkills.length > 0) {
                addSkillName(matchingSkills[0].name);
              } else if (cleanQuery && !hasExactExistingSkill) {
                void handleCreateAndAttach();
              }
            }
            if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          placeholder={placeholder}
          className="cms-input w-full rounded-md py-1.5 pl-8 pr-3 font-mono text-xs"
        />

        {open && (matchingSkills.length > 0 || (cleanQuery && !hasExactExistingSkill)) && (
          <div className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-white/15 dark:bg-[#161920]">
            {matchingSkills.map((skill) => (
              <button
                key={skill.id}
                type="button"
                onClick={() => addSkillName(skill.name)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-zinc-800 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/10"
              >
                <span className="font-medium">{skill.name}</span>
                <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                  {skill.category}
                </span>
              </button>
            ))}

            {cleanQuery && !hasExactExistingSkill && (
              <button
                type="button"
                disabled={creating}
                onClick={() => void handleCreateAndAttach()}
                className="mt-0.5 flex w-full items-center gap-1.5 rounded-md border-t border-zinc-100 px-2.5 py-2 text-left text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:border-white/10 dark:text-blue-400 dark:hover:bg-blue-500/10"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {creating
                    ? `Creating "${cleanQuery}"...`
                    : `Create skill '${cleanQuery}'`}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {helperText && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{helperText}</p>
      )}
    </div>
  );
}
