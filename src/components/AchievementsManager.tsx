import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Edit3, Plus, Trash2, Upload, X } from 'lucide-react';
import {
  getErrorMessage,
  isSafeHttpsUrl,
  recordAdminAuditLog,
  supabase,
  uploadPublicPortfolioAsset,
  type Achievement,
  type AchievementCategory,
} from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { usePortfolio } from '@/context/PortfolioContext';
import { ToggleSwitch } from '@/components/ToggleSwitch';
import { BlogRichEditor } from '@/components/BlogRichEditor';
import { SkillCombobox } from '@/components/SkillCombobox';
import { loadLinkedSkillNames, syncLinkedSkillsByName } from '@/lib/skillGraph';

type FilterCategory = 'all' | AchievementCategory;

export function AchievementsManager() {
  const { pushToast } = useComposer();
  const { refreshPortfolio } = usePortfolio();

  const [items, setItems] = useState<Achievement[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterCategory>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [category, setCategory] = useState<AchievementCategory>('achievement');
  const [title, setTitle] = useState('');
  const [issuer, setIssuer] = useState('');
  const [dateLabel, setDateLabel] = useState('');
  const [description, setDescription] = useState('');
  const [credentialUrl, setCredentialUrl] = useState('');
  const [linkedSkills, setLinkedSkills] = useState<string[]>([]);
  const [displayOrder, setDisplayOrder] = useState(1);
  const [isVisible, setIsVisible] = useState(true);
  const [descVisible, setDescVisible] = useState(true);
  const [uploadingAsset, setUploadingAsset] = useState(false);

  const handleAssetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAsset(true);
    try {
      const publicUrl = await uploadPublicPortfolioAsset(file, 'achievements');
      setCredentialUrl(publicUrl);
      pushToast('success', 'Asset uploaded to portfolio-assets.');
    } catch (err) {
      console.error('[AchievementsManager] Asset upload failed:', err);
      pushToast(
        'error',
        getErrorMessage(err, 'Storage bucket upload failed.')
      );
    } finally {
      setUploadingAsset(false);
    }
  };

  const loadItems = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('achievements')
      .select('*')
      .order('display_order', { ascending: true });

    if (error) {
      pushToast('error', error.message);
    } else if (Array.isArray(data)) {
      setItems(data as Achievement[]);
    }
    setLoading(false);
  }, [pushToast]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const filtered = useMemo(() => {
    if (filter === 'all') return items;
    return items.filter((item) => item.category === filter);
  }, [items, filter]);

  const resetForm = () => {
    setEditingId(null);
    setCategory(filter === 'all' ? 'achievement' : filter);
    setTitle('');
    setIssuer('');
    setDateLabel('');
    setDescription('');
    setCredentialUrl('');
    setLinkedSkills([]);
    setDisplayOrder(items.length + 1);
    setIsVisible(true);
    setDescVisible(true);
    setShowForm(false);
  };

  const startEdit = (item: Achievement) => {
    setEditingId(item.id);
    setCategory(item.category);
    setTitle(item.title);
    setIssuer(item.issuer || '');
    setDateLabel(item.date_label || '');
    setDescription(item.description || '');
    setCredentialUrl(item.credential_url || '');
    setLinkedSkills([]);
    void loadLinkedSkillNames(
      { table: 'certificate_skills', fkColumn: 'achievement_id' },
      item.id
    ).then((names) => {
      if (names) setLinkedSkills(names);
    });
    setDisplayOrder(item.display_order ?? 1);
    setIsVisible(item.is_visible);
    setDescVisible(item.description_visible);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (credentialUrl.trim() && !isSafeHttpsUrl(credentialUrl)) {
      pushToast('error', 'Credential / reference URL must begin with https://');
      return;
    }

    const payload = {
      category,
      title: title.trim(),
      issuer: issuer.trim() || null,
      date_label: dateLabel.trim() || null,
      description: description.trim() || null,
      credential_url: credentialUrl.trim() || null,
      display_order: Number(displayOrder) || 1,
      is_visible: isVisible,
      description_visible: descVisible,
    };

    const { data: savedRow, error } = editingId
      ? await supabase.from('achievements').update(payload).eq('id', editingId).select('id').single()
      : await supabase.from('achievements').insert(payload).select('id').single();

    if (error) {
      pushToast('error', error.message);
      return;
    }

    const savedId = editingId || (savedRow?.id as string | undefined);
    if (savedId) {
      await syncLinkedSkillsByName(
        { table: 'certificate_skills', fkColumn: 'achievement_id' },
        savedId,
        linkedSkills
      );
    }

    void recordAdminAuditLog({
      action: editingId ? 'achievement_updated' : 'achievement_created',
      targetTable: 'achievements',
      details: `${editingId ? 'Updated' : 'Created'} ${payload.category} "${payload.title}"`,
    });
    pushToast('success', editingId ? 'Entry updated.' : 'Entry created.');
    resetForm();
    await loadItems();
    await refreshPortfolio();
  };

  const handleToggle = async (
    item: Achievement,
    field: 'is_visible' | 'description_visible'
  ) => {
    const nextVal = !item[field];
    setItems((prev) =>
      prev.map((row) => (row.id === item.id ? { ...row, [field]: nextVal } : row))
    );

    const { error } = await supabase
      .from('achievements')
      .update({ [field]: nextVal })
      .eq('id', item.id);

    if (error) {
      pushToast('error', error.message);
      loadItems();
      return;
    }

    void recordAdminAuditLog({
      action: 'achievement_toggled',
      targetTable: 'achievements',
      details: `"${item.title}" ${field}=${nextVal}`,
    });
    pushToast('success', `"${item.title}" updated.`);
    await refreshPortfolio();
  };

  const handleMove = async (item: Achievement, delta: number) => {
    const nextOrder = Math.max(0, (item.display_order ?? 1) + delta);
    const { error } = await supabase
      .from('achievements')
      .update({ display_order: nextOrder })
      .eq('id', item.id);

    if (error) {
      pushToast('error', error.message);
      return;
    }
    await loadItems();
    await refreshPortfolio();
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('achievements').delete().eq('id', id);
    if (error) {
      pushToast('error', error.message);
      return;
    }
    void recordAdminAuditLog({
      action: 'achievement_deleted',
      targetTable: 'achievements',
      details: `Deleted achievement entry id=${id}`,
    });
    setConfirmDeleteId(null);
    pushToast('success', 'Entry deleted.');
    await loadItems();
    await refreshPortfolio();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', `All (${items.length})`],
              ['achievement', 'Achievements'],
              ['publication', 'Publications'],
              ['certification', 'Certifications'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 font-mono text-xs ${
                filter === key ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {!showForm && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setShowForm(true);
            }}
            className="cms-btn-primary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Entry</span>
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="glass-panel rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {editingId ? 'Edit Entry' : 'New Achievement / Publication / Certification'}
            </h3>
            <button
              type="button"
              onClick={resetForm}
              className="text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              aria-label="Cancel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AchievementCategory)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              >
                <option value="achievement">Achievement</option>
                <option value="publication">Publication</option>
                <option value="certification">Certification</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Issuer / Venue</label>
              <input
                type="text"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder="IEEE / AWS / ACM"
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Date Label</label>
              <input
                type="text"
                value={dateLabel}
                onChange={(e) => setDateLabel(e.target.value)}
                placeholder="Nov 2026"
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Display Order</label>
              <input
                type="number"
                value={displayOrder}
                onChange={(e) => setDisplayOrder(Number(e.target.value))}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                Credential / Reference URL (https://)
              </label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="url"
                  value={credentialUrl}
                  onChange={(e) => setCredentialUrl(e.target.value)}
                  placeholder="https://..."
                  className="cms-input w-full rounded-md px-3 py-2 font-mono text-xs"
                />
                <label className="cms-btn-secondary inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploadingAsset ? 'Uploading...' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    disabled={uploadingAsset}
                    onChange={handleAssetUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          <BlogRichEditor
            label="Description"
            value={description}
            onChange={setDescription}
            aiFieldContext={`${category} description${title ? ` for "${title}"` : ''}`}
            minHeightClass="min-h-[150px]"
            allowImageUpload={false}
          />

          <SkillCombobox
            label="Linked Skills (certificate_skills junction)"
            selected={linkedSkills}
            onChange={setLinkedSkills}
            defaultCategory="Security"
            placeholder="Search or create skills demonstrated by this certificate..."
          />

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-5">
              <ToggleSwitch
                checked={isVisible}
                onChange={() => setIsVisible((v) => !v)}
                label="Item Visible"
              />
              <ToggleSwitch
                checked={descVisible}
                onChange={() => setDescVisible((v) => !v)}
                label="Show Description"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetForm}
                className="cms-btn-secondary rounded-md px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="cms-btn-primary rounded-md px-4 py-2 text-xs font-semibold"
              >
                {editingId ? 'Save Changes' : 'Create Entry'}
              </button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((n) => (
            <div key={n} className="glass-panel h-20 rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-panel rounded-xl p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
          No entries in this category yet. Click &quot;Add Entry&quot; to create one.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="glass-panel flex flex-col justify-between gap-4 rounded-xl p-4 lg:flex-row lg:items-center"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span className="tabular-nums">#{item.display_order}</span>
                  <span>·</span>
                  <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-zinc-800 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200">
                    {item.category}
                  </span>
                  {item.issuer && (
                    <>
                      <span>·</span>
                      <span>{item.issuer}</span>
                    </>
                  )}
                  {item.date_label && (
                    <>
                      <span>·</span>
                      <span>{item.date_label}</span>
                    </>
                  )}
                </div>
                <h4 className="mt-1.5 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {item.title}
                </h4>
                {item.description && (
                  <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                    {item.description}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4 shrink-0">
                <ToggleSwitch
                  checked={item.is_visible}
                  onChange={() => handleToggle(item, 'is_visible')}
                  label="Item Visible"
                />
                <ToggleSwitch
                  checked={item.description_visible}
                  onChange={() => handleToggle(item, 'description_visible')}
                  label="Show Description"
                />

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleMove(item, -1)}
                    className="cms-btn-secondary rounded p-1.5"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMove(item, 1)}
                    className="cms-btn-secondary rounded p-1.5"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startEdit(item)}
                    className="cms-btn-secondary rounded p-1.5"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  {confirmDeleteId === item.id ? (
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="rounded border border-red-500/30 bg-red-500/15 px-2.5 py-1 font-mono text-[11px] text-red-700 dark:text-red-300"
                    >
                      Confirm
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="cms-btn-secondary rounded p-1.5 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
