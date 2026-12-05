import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Database, RefreshCw } from 'lucide-react';
import {
  DEFAULT_SITE_SECTIONS,
  getErrorMessage,
  recordAdminAuditLog,
  supabase,
  type SiteSection,
} from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { usePortfolio } from '@/context/PortfolioContext';
import { ToggleSwitch } from '@/components/ToggleSwitch';

const SECTION_DESCRIPTORS: Record<string, string> = {
  hero: 'Top hero headline, subtitle & architectural summary',
  about: 'About engineering philosophy & experience timeline',
  projects: 'Featured Projects section + /projects page & Navbar/Footer links',
  skills: 'Interactive Skills Matrix on Home',
  achievements: 'Achievements & honors section on Home',
  publications: 'Publications & technical monographs section on Home',
  certifications: 'Verified Certifications section on Home',
  cv: 'Web CV page (/cv) + Navbar/Footer links',
  contact: 'Direct Engineering Inquiry form (#contact) + Navbar Contact link',
  in_site_mail: 'Compose Mail header CTA, Footer link & Floating Mail Composer',
  blog: 'Blog articles (/blog & /blog/:slug) + Navbar/Footer links & Giscus',
};

export function VisibilityManager() {
  const { pushToast } = useComposer();
  const { refreshPortfolio } = usePortfolio();
  const [rows, setRows] = useState<SiteSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadSections = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('site_sections')
      .select('*')
      .order('display_order', { ascending: true });

    if (error) {
      pushToast('error', error.message);
      setRows([]);
    } else {
      setRows((data as SiteSection[]) || []);
    }
    setLoading(false);
  }, [pushToast]);

  useEffect(() => {
    loadSections();
  }, [loadSections]);

  const handleSeedDefaults = async () => {
    setSeeding(true);
    try {
      const payload = DEFAULT_SITE_SECTIONS.map((s) => ({
        section_key: s.section_key,
        title: s.title,
        subtitle: s.subtitle,
        description: s.description,
        is_visible: s.is_visible,
        description_visible: s.description_visible,
        display_order: s.display_order,
      }));

      const { error } = await supabase
        .from('site_sections')
        .upsert(payload, { onConflict: 'section_key', ignoreDuplicates: true });

      if (error) throw error;
      void recordAdminAuditLog({
        action: 'sections_initialized',
        targetTable: 'site_sections',
        details: 'Initialized default portfolio sections',
      });
      pushToast('success', 'Default portfolio sections initialized in Supabase.');
      await loadSections();
      await refreshPortfolio();
    } catch (err) {
      console.error('[VisibilityManager] Failed to initialize site_sections:', err);
      pushToast(
        'error',
        getErrorMessage(err, 'Failed to initialize site_sections.')
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleToggle = async (
    section: SiteSection,
    field: 'is_visible' | 'description_visible'
  ) => {
    const nextVal = !section[field];
    setBusyKey(`${section.section_key}:${field}`);

    // Optimistic update
    setRows((prev) =>
      prev.map((r) =>
        r.id === section.id ? { ...r, [field]: nextVal } : r
      )
    );

    const { error } = await supabase
      .from('site_sections')
      .update({ [field]: nextVal, updated_at: new Date().toISOString() })
      .eq('id', section.id);

    setBusyKey(null);

    if (error) {
      // Revert optimistic change
      setRows((prev) =>
        prev.map((r) =>
          r.id === section.id ? { ...r, [field]: !nextVal } : r
        )
      );
      pushToast('error', error.message);
      return;
    }

    void recordAdminAuditLog({
      action: 'visibility_toggled',
      targetTable: 'site_sections',
      details: `${section.section_key} ${field}=${nextVal}`,
    });
    pushToast(
      'success',
      `${section.title}: ${
        field === 'is_visible' ? 'Section' : 'Description'
      } ${nextVal ? 'visible' : 'hidden'}.`
    );
    await refreshPortfolio();
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= rows.length) return;

    const current = rows[index];
    const swap = rows[targetIndex];
    const currentOrder = current.display_order;
    const swapOrder =
      swap.display_order === currentOrder
        ? currentOrder + delta
        : swap.display_order;

    setBusyKey(`move:${current.id}`);

    const [resA, resB] = await Promise.all([
      supabase
        .from('site_sections')
        .update({ display_order: swapOrder, updated_at: new Date().toISOString() })
        .eq('id', current.id),
      supabase
        .from('site_sections')
        .update({ display_order: currentOrder, updated_at: new Date().toISOString() })
        .eq('id', swap.id),
    ]);

    setBusyKey(null);

    if (resA.error || resB.error) {
      pushToast('error', resA.error?.message || resB.error?.message || 'Reorder failed.');
      return;
    }

    void recordAdminAuditLog({
      action: 'section_reordered',
      targetTable: 'site_sections',
      details: `Moved "${current.title}" (${current.section_key})`,
    });
    pushToast('success', `Reordered "${current.title}".`);
    await loadSections();
    await refreshPortfolio();
  };

  if (loading) {
    return (
      <div className="space-y-3 animate-pulse">
        {[1, 2, 3, 4, 5].map((n) => (
          <div key={n} className="glass-panel h-20 rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel flex flex-col justify-between gap-4 rounded-xl p-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Master Visibility &amp; Section Order
          </h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Toggle entire sections, navigation links, or body descriptions on/off with
            instant live sync to the public portfolio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {rows.length < DEFAULT_SITE_SECTIONS.length && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedDefaults}
              className="cms-btn-primary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5" />
              <span>{seeding ? 'Initializing...' : 'Initialize Default Sections'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => loadSections()}
            className="cms-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 text-xs font-medium"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl p-10 text-center space-y-4">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            The <code className="font-mono text-zinc-900 dark:text-zinc-100">site_sections</code> table is
            currently empty. Initialize the default portfolio sections to enable
            granular visibility switches.
          </p>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeedDefaults}
            className="cms-btn-primary inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold"
          >
            <Database className="h-3.5 w-3.5" />
            <span>{seeding ? 'Initializing...' : 'Seed Default Portfolio Sections'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((section, idx) => (
            <div
              key={section.id}
              className="glass-panel flex flex-col justify-between gap-4 rounded-xl p-4 lg:flex-row lg:items-center"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span className="tabular-nums">#{section.display_order}</span>
                  <span>·</span>
                  <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-zinc-800 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200">
                    {section.section_key}
                  </span>
                  <span>·</span>
                  <span>
                    {SECTION_DESCRIPTORS[section.section_key] || 'Portfolio section'}
                  </span>
                </div>
                <h3 className="mt-1.5 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {section.title}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-5 shrink-0">
                <ToggleSwitch
                  checked={section.is_visible}
                  disabled={busyKey === `${section.section_key}:is_visible`}
                  onChange={() => handleToggle(section, 'is_visible')}
                  label="Section Visible"
                />

                <ToggleSwitch
                  checked={section.description_visible}
                  disabled={busyKey === `${section.section_key}:description_visible`}
                  onChange={() => handleToggle(section, 'description_visible')}
                  label="Show Description"
                />

                <div className="flex items-center gap-1 border-l border-zinc-200 pl-4 dark:border-white/10">
                  <button
                    type="button"
                    disabled={idx === 0 || busyKey === `move:${section.id}`}
                    onClick={() => handleMove(idx, -1)}
                    className="cms-btn-secondary rounded p-1.5 disabled:opacity-30"
                    title="Move section up"
                    aria-label={`Move ${section.title} up`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === rows.length - 1 || busyKey === `move:${section.id}`}
                    onClick={() => handleMove(idx, 1)}
                    className="cms-btn-secondary rounded p-1.5 disabled:opacity-30"
                    title="Move section down"
                    aria-label={`Move ${section.title} down`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
