import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Plus,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  getErrorMessage,
  isSafeHttpsUrl,
  mapProjectRow,
  normalizeTechStack,
  recordAdminAuditLog,
  supabase,
  uploadPublicPortfolioAsset,
  type Project,
} from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { usePortfolio } from '@/context/PortfolioContext';
import { ToggleSwitch } from '@/components/ToggleSwitch';
import { EnhanceWithAiControl } from '@/components/EnhanceWithAiControl';

async function uploadPortfolioMedia(file: File): Promise<string> {
  return uploadPublicPortfolioAsset(file, 'projects');
}

export function ProjectsManager() {
  const { pushToast } = useComposer();
  const { refreshPortfolio } = usePortfolio();

  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [category, setCategory] = useState('Distributed Systems');
  const [status, setStatus] = useState('Production');
  const [shortDesc, setShortDesc] = useState('');
  const [fullDesc, setFullDesc] = useState('');
  const [archNotes, setArchNotes] = useState('');
  const [techStack, setTechStack] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [galleryUrls, setGalleryUrls] = useState('');
  const [liveUrl, setLiveUrl] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [displayOrder, setDisplayOrder] = useState(1);
  const [isVisible, setIsVisible] = useState(true);
  const [descVisible, setDescVisible] = useState(true);
  const [isFeatured, setIsFeatured] = useState(false);
  const [uploading, setUploading] = useState(false);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from('projects').select('*');
    if (error) {
      pushToast('error', error.message);
    } else if (Array.isArray(data)) {
      const mapped = data
        .map((r) => mapProjectRow(r as Record<string, unknown>))
        .sort((a, b) => a.display_order - b.display_order);
      setProjects(mapped);
    }
    setLoading(false);
  }, [pushToast]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setSlug('');
    setCategory('Distributed Systems');
    setStatus('Production');
    setShortDesc('');
    setFullDesc('');
    setArchNotes('');
    setTechStack('');
    setImageUrl('');
    setGalleryUrls('');
    setLiveUrl('');
    setGithubUrl('');
    setDisplayOrder(projects.length + 1);
    setIsVisible(true);
    setDescVisible(true);
    setIsFeatured(false);
    setShowForm(false);
  };

  const startEdit = (p: Project) => {
    setEditingId(p.id);
    setTitle(p.title);
    setSlug(p.slug || '');
    setCategory(p.category);
    setStatus(p.status || 'Production');
    setShortDesc(p.short_description || p.short_summary || p.summary);
    setFullDesc(p.full_description || p.description || '');
    setArchNotes(p.architecture_notes || '');
    setTechStack(normalizeTechStack(p.tech_stack).join(', '));
    setImageUrl(p.image_url || p.thumbnail_url || '');
    setGalleryUrls(Array.isArray(p.gallery_urls) ? p.gallery_urls.join('\n') : '');
    setLiveUrl(p.live_url || '');
    setGithubUrl(p.github_url || '');
    setDisplayOrder(p.display_order);
    setIsVisible(p.is_visible);
    setDescVisible(p.description_visible);
    setIsFeatured(p.is_featured);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveUrl.trim() && !isSafeHttpsUrl(liveUrl)) {
      pushToast('error', 'Live URL must begin with https://');
      return;
    }
    if (githubUrl.trim() && !isSafeHttpsUrl(githubUrl)) {
      pushToast('error', 'GitHub URL must begin with https://');
      return;
    }

    const orderNum = Number(displayOrder) || 1;
    const payload = {
      title: title.trim(),
      slug:
        slug.trim() ||
        title
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, ''),
      category: category.trim() || 'Engineering',
      status: status.trim() || 'Production',
      short_description: shortDesc.trim(),
      short_summary: shortDesc.trim(),
      full_description: fullDesc.trim() || null,
      description: fullDesc.trim() || shortDesc.trim() || null,
      architecture_notes: archNotes.trim() || null,
      tech_stack: techStack
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      image_url: imageUrl.trim() || null,
      thumbnail_url: imageUrl.trim() || null,
      gallery_urls: galleryUrls
        .split(/\r?\n/)
        .map((u) => u.trim())
        .filter(Boolean),
      live_url: liveUrl.trim() || null,
      github_url: githubUrl.trim() || null,
      display_order: orderNum,
      sort_order: orderNum,
      is_visible: isVisible,
      is_published: isVisible,
      description_visible: descVisible,
      is_featured: isFeatured,
    };

    const { error } = editingId
      ? await supabase.from('projects').update(payload).eq('id', editingId)
      : await supabase.from('projects').insert(payload);

    if (error) {
      pushToast('error', error.message);
      return;
    }

    void recordAdminAuditLog({
      action: editingId ? 'project_updated' : 'project_created',
      targetTable: 'projects',
      details: `${editingId ? 'Updated' : 'Created'} project "${payload.title}"`,
    });
    pushToast('success', editingId ? 'Project updated.' : 'Project created.');
    resetForm();
    await loadProjects();
    await refreshPortfolio();
  };

  const handleToggle = async (
    project: Project,
    field: 'is_visible' | 'description_visible' | 'is_featured'
  ) => {
    const nextVal = !project[field];
    const patch: Record<string, boolean> = { [field]: nextVal };
    if (field === 'is_visible') {
      patch.is_published = nextVal;
    }

    setProjects((prev) =>
      prev.map((p) => (p.id === project.id ? { ...p, ...patch } : p))
    );

    const { error } = await supabase
      .from('projects')
      .update(patch)
      .eq('id', project.id);

    if (error) {
      pushToast('error', error.message);
      loadProjects();
      return;
    }

    void recordAdminAuditLog({
      action: 'project_toggled',
      targetTable: 'projects',
      details: `"${project.title}" ${field}=${nextVal}`,
    });
    pushToast(
      'success',
      `"${project.title}" updated.`
    );
    await refreshPortfolio();
  };

  const handleMove = async (project: Project, delta: number) => {
    const nextOrder = Math.max(0, project.display_order + delta);
    const { error } = await supabase
      .from('projects')
      .update({ display_order: nextOrder, sort_order: nextOrder })
      .eq('id', project.id);

    if (error) {
      pushToast('error', error.message);
      return;
    }
    await loadProjects();
    await refreshPortfolio();
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('projects').delete().eq('id', id);
    if (error) {
      pushToast('error', error.message);
      return;
    }
    void recordAdminAuditLog({
      action: 'project_deleted',
      targetTable: 'projects',
      details: `Deleted project id=${id}`,
    });
    setConfirmDeleteId(null);
    pushToast('success', 'Project deleted.');
    await loadProjects();
    await refreshPortfolio();
  };

  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'thumbnail' | 'gallery'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const publicUrl = await uploadPortfolioMedia(file);
      if (target === 'thumbnail') {
        setImageUrl(publicUrl);
      } else {
        setGalleryUrls((prev) => (prev.trim() ? `${prev.trim()}\n${publicUrl}` : publicUrl));
      }
      pushToast('success', 'Image uploaded to storage.');
    } catch (err) {
      console.error('[ProjectsManager] Image upload failed:', err);
      pushToast(
        'error',
        getErrorMessage(err, 'Storage bucket upload failed.')
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-white/10">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Projects Manager ({projects.length})
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Add, edit, reorder, and toggle item or description visibility per project.
          </p>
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
            <span>New Project</span>
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="glass-panel rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {editingId ? 'Edit Project' : 'Create Project'}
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

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Category</label>
              <input
                type="text"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Status</label>
              <input
                type="text"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Slug (optional)</label>
              <input
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                Tech Stack (comma separated)
              </label>
              <input
                type="text"
                value={techStack}
                onChange={(e) => setTechStack(e.target.value)}
                placeholder="TypeScript, Go, Postgres, Redis"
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

          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">Short Description</label>
            <input
              type="text"
              required
              value={shortDesc}
              onChange={(e) => setShortDesc(e.target.value)}
              className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
            />
            <EnhanceWithAiControl
              value={shortDesc}
              fieldContext={`Project short summary (1-2 crisp sentences)${title ? ` for "${title}"` : ''}`}
              defaultTone="concise"
              onApply={setShortDesc}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Full Description</label>
              <textarea
                rows={4}
                value={fullDesc}
                onChange={(e) => setFullDesc(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
              <EnhanceWithAiControl
                value={fullDesc}
                fieldContext={`Project full description${title ? ` for "${title}"` : ''}`}
                onApply={setFullDesc}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Architecture Notes</label>
              <textarea
                rows={4}
                value={archNotes}
                onChange={(e) => setArchNotes(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
              <EnhanceWithAiControl
                value={archNotes}
                fieldContext={`Project architecture and systems notes${title ? ` for "${title}"` : ''}`}
                defaultTone="technical"
                onApply={setArchNotes}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs text-zinc-600 dark:text-zinc-400">Image URL</label>
                <label className="inline-flex cursor-pointer items-center gap-1 font-mono text-[11px] font-medium text-zinc-700 hover:underline dark:text-zinc-300">
                  <Upload className="h-3 w-3" />
                  <span>{uploading ? 'Uploading...' : 'Upload Image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e, 'thumbnail')}
                  />
                </label>
              </div>
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs text-zinc-600 dark:text-zinc-400">
                  Gallery URLs (one per line)
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1 font-mono text-[11px] font-medium text-zinc-700 hover:underline dark:text-zinc-300">
                  <Upload className="h-3 w-3" />
                  <span>Add Gallery Image</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e, 'gallery')}
                  />
                </label>
              </div>
              <textarea
                rows={2}
                value={galleryUrls}
                onChange={(e) => setGalleryUrls(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Live URL (https://)</label>
              <input
                type="url"
                value={liveUrl}
                onChange={(e) => setLiveUrl(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                GitHub URL (https://)
              </label>
              <input
                type="url"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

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
              <ToggleSwitch
                checked={isFeatured}
                onChange={() => setIsFeatured((v) => !v)}
                label="Featured on Home"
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
                {editingId ? 'Save Changes' : 'Create Project'}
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
      ) : projects.length === 0 ? (
        <div className="glass-panel rounded-xl p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
          No projects yet. Click &quot;New Project&quot; to create one.
        </div>
      ) : (
        <div className="space-y-3">
          {projects.map((p) => (
            <div
              key={p.id}
              className="glass-panel flex flex-col justify-between gap-4 rounded-xl p-4 lg:flex-row lg:items-center"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span className="tabular-nums">#{p.display_order}</span>
                  <span>·</span>
                  <span>{p.category}</span>
                  <span>·</span>
                  <span
                    className={
                      p.is_visible
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }
                  >
                    {p.is_visible ? 'Visible' : 'Hidden'}
                  </span>
                </div>
                <h3 className="mt-1 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {p.title}
                </h3>
                <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                  {p.short_description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 shrink-0">
                <ToggleSwitch
                  checked={p.is_visible}
                  onChange={() => handleToggle(p, 'is_visible')}
                  label="Item Visible"
                />
                <ToggleSwitch
                  checked={p.description_visible}
                  onChange={() => handleToggle(p, 'description_visible')}
                  label="Show Description"
                />

                <button
                  type="button"
                  onClick={() => handleToggle(p, 'is_featured')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-mono text-[11px] ${
                    p.is_featured ? 'cms-tab-active' : 'cms-tab'
                  }`}
                >
                  <Star className="h-3 w-3" />
                  <span>Featured</span>
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleMove(p, -1)}
                    className="cms-btn-secondary rounded p-1.5"
                    title="Move earlier"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMove(p, 1)}
                    className="cms-btn-secondary rounded p-1.5"
                    title="Move later"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startEdit(p)}
                    className="cms-btn-secondary rounded p-1.5"
                    title="Edit project"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  {confirmDeleteId === p.id ? (
                    <button
                      type="button"
                      onClick={() => handleDelete(p.id)}
                      className="rounded border border-red-500/30 bg-red-500/15 px-2.5 py-1 font-mono text-[11px] text-red-700 hover:bg-red-500/25 dark:text-red-300"
                    >
                      Confirm Delete
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(p.id)}
                      className="cms-btn-secondary rounded p-1.5 hover:text-red-600 dark:hover:text-red-400"
                      title="Delete project"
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
