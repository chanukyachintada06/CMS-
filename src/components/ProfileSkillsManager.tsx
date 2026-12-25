import { useCallback, useEffect, useRef, useState } from 'react';
import { Edit3, Film, Image as ImageIcon, Music, Save, Trash2, Upload, X } from 'lucide-react';
import {
  DEFAULT_SITE_SECTIONS,
  formatExperiencePeriod,
  getErrorMessage,
  getMediaKindFromUrl,
  mapExperienceRow,
  mapSkillRow,
  recordAdminAuditLog,
  supabase,
  uploadPublicPortfolioAsset,
  type ExperienceItem,
  type SiteSection,
  type SiteSectionKey,
  type Skill,
} from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { usePortfolio } from '@/context/PortfolioContext';
import { ToggleSwitch } from '@/components/ToggleSwitch';
import { CvManager } from '@/components/CvManager';
import { EnhanceWithAiControl } from '@/components/EnhanceWithAiControl';
import { BlogRichEditor } from '@/components/BlogRichEditor';
import { SkillCombobox } from '@/components/SkillCombobox';
import { loadLinkedSkillNames, syncLinkedSkillsByName } from '@/lib/skillGraph';
import { extractPlainTextFromBlog, isLikelyHtml } from '@/utils/blogContent';

function parseRichHighlights(raw: string): string[] {
  if (!raw.trim()) return [];
  if (!isLikelyHtml(raw)) {
    return raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }
  if (typeof window !== 'undefined') {
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    const items = Array.from(doc.querySelectorAll('li'))
      .map((li) => (li.textContent || '').trim())
      .filter(Boolean);
    if (items.length > 0) return items;
  }
  return extractPlainTextFromBlog(raw)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

type SubPanel = 'bio' | 'skills' | 'experience' | 'cv';

interface SectionBadgeMeta {
  label: string;
  toggleLabel: string;
  placeholder: string;
  hint: string;
}

const SECTION_BADGE_CONFIG: Partial<Record<SiteSectionKey, SectionBadgeMeta>> = {
  hero: {
    label: 'Availability / Status Badge Text',
    toggleLabel: 'Show Availability Badge',
    placeholder: 'Available for Staff & Principal Systems Roles',
    hint: 'Synced to both the top Hero pill and the Contact Me section pill. Leave empty or switch off "Show Availability Badge" to hide both.',
  },
  about: {
    label: 'Section Badge Text',
    toggleLabel: 'Show Section Badge',
    placeholder: 'Architecture & Background',
    hint: 'Leave empty or switch off "Show Section Badge" to hide the eyebrow pill above About Me.',
  },
  projects: {
    label: 'Section Badge Text',
    toggleLabel: 'Show Section Badge',
    placeholder: 'Production Systems',
    hint: 'Leave empty or switch off "Show Section Badge" to hide the eyebrow pill above Featured Projects.',
  },
  skills: {
    label: 'Section Badge Text',
    toggleLabel: 'Show Section Badge',
    placeholder: 'Capability Matrix',
    hint: 'Leave empty or switch off "Show Section Badge" to hide the eyebrow pill above Technical Capabilities.',
  },
  contact: {
    label: 'Section Badge Text (Legacy)',
    toggleLabel: 'Show Section Badge',
    placeholder: 'Available for Staff & Principal Systems Roles',
    hint: 'The Contact Me eyebrow pill now syncs directly with the Hero Availability / Status Badge.',
  },
  blog: {
    label: 'Section Badge Text',
    toggleLabel: 'Show Section Badge',
    placeholder: 'Blog & Notes',
    hint: 'Leave empty or switch off "Show Section Badge" to hide the eyebrow pill on /blog.',
  },
};

export function ProfileSkillsManager() {
  const { pushToast } = useComposer();
  const { refreshPortfolio } = usePortfolio();
  const [panel, setPanel] = useState<SubPanel>('bio');

  // Sections copy state
  const [sections, setSections] = useState<SiteSection[]>([]);
  const [selectedKey, setSelectedKey] = useState<SiteSectionKey>('hero');
  const [secTitle, setSecTitle] = useState('');
  const [secSubtitle, setSecSubtitle] = useState('');
  const [secDesc, setSecDesc] = useState('');
  const [secVisible, setSecVisible] = useState(true);
  const [secDescVisible, setSecDescVisible] = useState(true);
  const [secImageUrl, setSecImageUrl] = useState('');
  const [secImageVisible, setSecImageVisible] = useState(true);
  const [secBadgeText, setSecBadgeText] = useState('');
  const [secBadgeVisible, setSecBadgeVisible] = useState(true);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadedMediaKind, setUploadedMediaKind] = useState<'image' | 'audio' | 'video' | null>(null);
  const [savingSection, setSavingSection] = useState(false);
  const [busyToggleKey, setBusyToggleKey] = useState<string | null>(null);
  const selectedKeyRef = useRef<SiteSectionKey>(selectedKey);
  selectedKeyRef.current = selectedKey;
  const sectionsRef = useRef<SiteSection[]>(sections);
  sectionsRef.current = sections;
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

  // Skills state
  const [skills, setSkills] = useState<Skill[]>([]);
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [skillName, setSkillName] = useState('');
  const [skillCat, setSkillCat] = useState('Backend & Systems');
  const [skillOrder, setSkillOrder] = useState(1);
  const [skillVisible, setSkillVisible] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Experience state
  const [experience, setExperience] = useState<ExperienceItem[]>([]);
  const [editingExpId, setEditingExpId] = useState<string | null>(null);
  const [expRole, setExpRole] = useState('');
  const [expCompany, setExpCompany] = useState('');
  const [expLocation, setExpLocation] = useState('');
  const [expStart, setExpStart] = useState('');
  const [expEnd, setExpEnd] = useState('');
  const [expCurrent, setExpCurrent] = useState(false);
  const [expSummary, setExpSummary] = useState('');
  const [expHighlights, setExpHighlights] = useState('');
  const [expSkills, setExpSkills] = useState<string[]>([]);
  const [expOrder, setExpOrder] = useState(1);
  const [expVisible, setExpVisible] = useState(true);
  const [expDescVisible, setExpDescVisible] = useState(true);

  const syncSectionForm = useCallback((key: SiteSectionKey, list: SiteSection[]) => {
    const found =
      list.find((s) => s.section_key === key) ||
      DEFAULT_SITE_SECTIONS.find((s) => s.section_key === key);
    if (found) {
      const badgeConfig = SECTION_BADGE_CONFIG[key];
      setSecTitle(found.title || '');
      setSecSubtitle(found.subtitle || '');
      setSecDesc(found.description || '');
      setSecVisible(found.is_visible);
      setSecDescVisible(found.description_visible);
      setSecImageUrl(found.image_url || '');
      setSecImageVisible(found.image_visible ?? true);
      setSecBadgeText(
        found.badge_text ?? (badgeConfig ? badgeConfig.placeholder : '')
      );
      setSecBadgeVisible(found.badge_visible ?? true);
      setUploadedMediaKind(null);
    }
  }, []);

  const loadData = useCallback(async () => {
    const [secRes, skillRes, expRes] = await Promise.all([
      supabase.from('site_sections').select('*').order('display_order', { ascending: true }),
      supabase.from('skills').select('*'),
      supabase.from('experience').select('*'),
    ]);

    const nextSections =
      !secRes.error && Array.isArray(secRes.data) && secRes.data.length > 0
        ? (secRes.data as SiteSection[])
        : DEFAULT_SITE_SECTIONS;
    setSections(nextSections);
    syncSectionForm(selectedKeyRef.current, nextSections);

    if (!skillRes.error && Array.isArray(skillRes.data)) {
      setSkills(
        skillRes.data
          .map((r) => mapSkillRow(r as Record<string, unknown>))
          .sort((a, b) => a.display_order - b.display_order)
      );
    }

    if (!expRes.error && Array.isArray(expRes.data)) {
      setExperience(
        expRes.data
          .map((r) => mapExperienceRow(r as Record<string, unknown>))
          .sort((a, b) => a.display_order - b.display_order)
      );
    }
  }, [syncSectionForm]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (sectionsRef.current.length > 0) {
      syncSectionForm(selectedKey, sectionsRef.current);
    }
  }, [selectedKey, syncSectionForm]);

  const handleHeroMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const MAX_MEDIA_BYTES = 52428800; // 50MB
    if (file.size > MAX_MEDIA_BYTES) {
      pushToast('error', 'Media file exceeds the 50MB size limit.');
      return;
    }

    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const allowedExts = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp3', 'mp4']);
    if (!allowedExts.has(ext)) {
      pushToast('error', 'Unsupported format. Allowed: PNG, JPG, WEBP, GIF, MP3, MP4.');
      return;
    }

    setUploadingMedia(true);
    try {
      const publicUrl = await uploadPublicPortfolioAsset(file, 'profile');
      setSecImageUrl(publicUrl);
      setSecImageVisible(true);
      if (ext === 'mp4' || file.type === 'video/mp4') {
        setUploadedMediaKind('video');
      } else if (ext === 'mp3' || file.type === 'audio/mpeg' || file.type === 'audio/mp3') {
        setUploadedMediaKind('audio');
      } else {
        setUploadedMediaKind('image');
      }
      pushToast('success', 'Uploaded Hero/Profile media. Click "Save Section Copy" to publish.');
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Media upload failed.'));
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSaveSectionCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSection(true);
    try {
      const defOrder =
        DEFAULT_SITE_SECTIONS.find((s) => s.section_key === selectedKey)
          ?.display_order ?? 1;
      const existing = sections.find((s) => s.section_key === selectedKey);
      const supportsBadge = Boolean(SECTION_BADGE_CONFIG[selectedKey]);

      const { error } = await supabase.from('site_sections').upsert(
        {
          section_key: selectedKey,
          title: secTitle.trim(),
          subtitle: secSubtitle.trim() || null,
          description: secDesc.trim() || null,
          image_url: secImageUrl.trim() || null,
          image_visible: secImageVisible,
          badge_text: supportsBadge
            ? secBadgeText.trim()
            : existing?.badge_text ?? null,
          badge_visible: supportsBadge
            ? secBadgeVisible
            : existing?.badge_visible ?? true,
          is_visible: secVisible,
          description_visible: secDescVisible,
          display_order: existing?.display_order ?? defOrder,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'section_key' }
      );

      if (error) throw error;
      void recordAdminAuditLog({
        action: 'section_copy_saved',
        targetTable: 'site_sections',
        details: `Updated section "${selectedKey}" copy`,
      });
      pushToast('success', `Saved "${selectedKey}" section settings.`);
      await loadData();
      await refreshPortfolio();
    } catch (err) {
      console.error('[ProfileSkillsManager] Save section copy failed:', err);
      pushToast('error', getErrorMessage(err, 'Save failed.'));
    } finally {
      setSavingSection(false);
    }
  };

  type SectionToggleField =
    | 'is_visible'
    | 'description_visible'
    | 'badge_visible'
    | 'image_visible';

  const handleToggleSectionFlag = async (field: SectionToggleField) => {
    const key = selectedKey;
    const lockKey = `section:${key}:${field}`;
    if (busyToggleKey === lockKey) return;

    const currentVal =
      field === 'is_visible'
        ? secVisible
        : field === 'description_visible'
          ? secDescVisible
          : field === 'badge_visible'
            ? secBadgeVisible
            : secImageVisible;
    const nextVal = !currentVal;

    const fallback = DEFAULT_SITE_SECTIONS.find((s) => s.section_key === key);
    const existing = sections.find((s) => s.section_key === key) || fallback;
    const prevSections = sections;
    const supportsBadge = Boolean(SECTION_BADGE_CONFIG[key]);

    const applyLocalBool = (val: boolean) => {
      if (field === 'is_visible') setSecVisible(val);
      else if (field === 'description_visible') setSecDescVisible(val);
      else if (field === 'badge_visible') setSecBadgeVisible(val);
      else setSecImageVisible(val);
    };

    const mergedRow: SiteSection = {
      id: existing?.id || key,
      section_key: key,
      title: existing?.title || secTitle.trim() || key,
      subtitle: existing?.subtitle ?? (secSubtitle.trim() || null),
      description: existing?.description ?? (secDesc.trim() || null),
      image_url: existing?.image_url ?? (secImageUrl.trim() || null),
      image_visible:
        field === 'image_visible' ? nextVal : existing?.image_visible ?? secImageVisible,
      badge_text:
        existing?.badge_text ?? (supportsBadge ? secBadgeText.trim() : null),
      badge_visible:
        field === 'badge_visible' ? nextVal : existing?.badge_visible ?? secBadgeVisible,
      is_visible: field === 'is_visible' ? nextVal : existing?.is_visible ?? secVisible,
      description_visible:
        field === 'description_visible'
          ? nextVal
          : existing?.description_visible ?? secDescVisible,
      display_order: existing?.display_order ?? fallback?.display_order ?? 1,
      updated_at: new Date().toISOString(),
    };

    const fieldLabel =
      field === 'is_visible'
        ? 'Section visibility'
        : field === 'description_visible'
          ? 'Description visibility'
          : field === 'badge_visible'
            ? key === 'hero'
              ? 'Availability badge visibility'
              : 'Section badge visibility'
            : 'Media visibility';

    setBusyToggleKey(lockKey);
    applyLocalBool(nextVal);
    setSections((prev) => {
      const exists = prev.some((s) => s.section_key === key);
      return exists
        ? prev.map((s) => (s.section_key === key ? { ...s, [field]: nextVal } : s))
        : [...prev, mergedRow];
    });

    try {
      const { error } = await supabase.from('site_sections').upsert(
        {
          section_key: key,
          title: mergedRow.title,
          subtitle: mergedRow.subtitle,
          description: mergedRow.description,
          image_url: mergedRow.image_url,
          image_visible: mergedRow.image_visible,
          badge_text: mergedRow.badge_text,
          badge_visible: mergedRow.badge_visible,
          is_visible: mergedRow.is_visible,
          description_visible: mergedRow.description_visible,
          display_order: mergedRow.display_order,
          updated_at: mergedRow.updated_at,
        },
        { onConflict: 'section_key' }
      );

      if (error) throw error;

      void recordAdminAuditLog({
        action: 'section_visibility_toggled',
        targetTable: 'site_sections',
        details: `Set "${key}".${field} = ${nextVal}`,
      });
      pushToast('success', `${fieldLabel} for "${key}" ${nextVal ? 'enabled' : 'disabled'}.`);
      await refreshPortfolio();
    } catch (err) {
      applyLocalBool(currentVal);
      setSections(prevSections);
      pushToast('error', getErrorMessage(err, 'Failed to update section visibility.'));
    } finally {
      setBusyToggleKey(null);
    }
  };

  // Skills handlers
  const handleSaveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    const orderNum = Number(skillOrder) || 1;
    const payload = {
      name: skillName.trim(),
      category: skillCat.trim() || 'Core Engineering',
      display_order: orderNum,
      sort_order: orderNum,
      is_visible: skillVisible,
    };

    const { error } = editingSkillId
      ? await supabase.from('skills').update(payload).eq('id', editingSkillId)
      : await supabase.from('skills').insert(payload);

    if (error) {
      pushToast('error', error.message);
      return;
    }

    void recordAdminAuditLog({
      action: editingSkillId ? 'skill_updated' : 'skill_created',
      targetTable: 'skills',
      details: `${editingSkillId ? 'Updated' : 'Added'} skill "${payload.name}"`,
    });
    pushToast('success', editingSkillId ? 'Skill updated.' : 'Skill added.');
    setEditingSkillId(null);
    setSkillName('');
    setSkillOrder(skills.length + 2);
    setSkillVisible(true);
    await loadData();
    await refreshPortfolio();
  };

  const handleToggleSkillVisible = async (skill: Skill) => {
    const lockKey = `skill:${skill.id}`;
    if (busyToggleKey === lockKey) return;

    const prevVal = skill.is_visible;
    const nextVal = !prevVal;
    setBusyToggleKey(lockKey);
    setSkills((prev) =>
      prev.map((s) => (s.id === skill.id ? { ...s, is_visible: nextVal } : s))
    );
    if (editingSkillId === skill.id) {
      setSkillVisible(nextVal);
    }

    try {
      const { error } = await supabase
        .from('skills')
        .update({ is_visible: nextVal })
        .eq('id', skill.id);
      if (error) throw error;

      void recordAdminAuditLog({
        action: 'skill_visibility_toggled',
        targetTable: 'skills',
        details: `Set skill "${skill.name}" is_visible = ${nextVal}`,
      });
      pushToast('success', `${skill.name} ${nextVal ? 'visible' : 'hidden'}.`);
      await refreshPortfolio();
    } catch (err) {
      setSkills((prev) =>
        prev.map((s) => (s.id === skill.id ? { ...s, is_visible: prevVal } : s))
      );
      if (editingSkillId === skill.id) {
        setSkillVisible(prevVal);
      }
      pushToast('error', getErrorMessage(err, 'Failed to update skill visibility.'));
    } finally {
      setBusyToggleKey(null);
    }
  };

  // Experience handlers
  const resetExpForm = () => {
    setEditingExpId(null);
    setExpRole('');
    setExpCompany('');
    setExpLocation('');
    setExpStart('');
    setExpEnd('');
    setExpCurrent(false);
    setExpSummary('');
    setExpHighlights('');
    setExpSkills([]);
    setExpOrder(experience.length + 1);
    setExpVisible(true);
    setExpDescVisible(true);
  };

  const handleSaveExp = async (e: React.FormEvent) => {
    e.preventDefault();
    const orderNum = Number(expOrder) || 1;
    const startDate = expStart.trim();
    const endDate = expCurrent ? null : expEnd.trim() || null;
    const period = formatExperiencePeriod({
      start_date: startDate,
      end_date: endDate,
      is_current: expCurrent,
    });
    const payload = {
      role: expRole.trim(),
      company: expCompany.trim(),
      organization: expCompany.trim(),
      location: expLocation.trim() || null,
      start_date: startDate,
      end_date: endDate,
      is_current: expCurrent,
      period,
      summary: expSummary.trim() || null,
      highlights: parseRichHighlights(expHighlights),
      display_order: orderNum,
      sort_order: orderNum,
      is_visible: expVisible,
      description_visible: expDescVisible,
    };

    const { data: savedRow, error } = editingExpId
      ? await supabase.from('experience').update(payload).eq('id', editingExpId).select('id').single()
      : await supabase.from('experience').insert(payload).select('id').single();

    if (error) {
      pushToast('error', error.message);
      return;
    }

    const savedId = editingExpId || (savedRow?.id as string | undefined);
    if (savedId) {
      await syncLinkedSkillsByName(
        { table: 'experience_skills', fkColumn: 'experience_id' },
        savedId,
        expSkills
      );
    }
    void recordAdminAuditLog({
      action: editingExpId ? 'experience_updated' : 'experience_created',
      targetTable: 'experience',
      details: `${editingExpId ? 'Updated' : 'Added'} role "${payload.role}" at "${payload.company}"`,
    });
    pushToast('success', editingExpId ? 'Experience updated.' : 'Experience added.');
    resetExpForm();
    await loadData();
    await refreshPortfolio();
  };

  const handleToggleExp = async (
    item: ExperienceItem,
    field: 'is_visible' | 'description_visible'
  ) => {
    const lockKey = `exp:${item.id}:${field}`;
    if (busyToggleKey === lockKey) return;

    const prevVal = item[field];
    const nextVal = !prevVal;
    const syncEditForm = (val: boolean) => {
      if (editingExpId !== item.id) return;
      if (field === 'is_visible') setExpVisible(val);
      else setExpDescVisible(val);
    };

    setBusyToggleKey(lockKey);
    setExperience((prev) =>
      prev.map((row) => (row.id === item.id ? { ...row, [field]: nextVal } : row))
    );
    syncEditForm(nextVal);

    try {
      const { error } = await supabase
        .from('experience')
        .update({ [field]: nextVal })
        .eq('id', item.id);
      if (error) throw error;

      void recordAdminAuditLog({
        action: 'experience_visibility_toggled',
        targetTable: 'experience',
        details: `Set experience "${item.role}".${field} = ${nextVal}`,
      });
      pushToast('success', `Updated "${item.role}".`);
      await refreshPortfolio();
    } catch (err) {
      setExperience((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, [field]: prevVal } : row))
      );
      syncEditForm(prevVal);
      pushToast('error', getErrorMessage(err, 'Failed to update experience visibility.'));
    } finally {
      setBusyToggleKey(null);
    }
  };

  const handleDelete = async (table: 'skills' | 'experience', id: string) => {
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) {
      pushToast('error', error.message);
      return;
    }
    void recordAdminAuditLog({
      action: `${table}_deleted`,
      targetTable: table,
      details: `Deleted ${table} entry id=${id}`,
    });
    setConfirmDeleteId(null);
    pushToast('success', 'Entry deleted.');
    await loadData();
    await refreshPortfolio();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 pb-4 dark:border-white/10">
        {(
          [
            ['bio', 'Hero, About & Section Copy'],
            ['skills', `Skills (${skills.length})`],
            ['experience', `Experience (${experience.length})`],
            ['cv', 'CV (.docx Scrubber & Publisher)'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setPanel(key);
              setConfirmDeleteId(null);
            }}
            className={`whitespace-nowrap rounded-md px-3.5 py-1.5 font-mono text-xs ${
              panel === key ? 'cms-tab-active' : 'cms-tab'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* BIO & SECTION COPY EDITOR */}
      {panel === 'bio' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-1.5">
            {DEFAULT_SITE_SECTIONS.map((def) => {
              const live = sections.find((s) => s.section_key === def.section_key) || def;
              const active = selectedKey === def.section_key;
              return (
                <button
                  key={def.section_key}
                  type="button"
                  onClick={() => setSelectedKey(def.section_key)}
                  className={`flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-xs transition-engineered ${
                    active
                      ? 'border-zinc-900 bg-zinc-100 text-zinc-900 dark:border-white/30 dark:bg-white/[0.08] dark:text-zinc-100'
                      : 'border-zinc-200 bg-white text-zinc-500 hover:border-zinc-300 hover:text-zinc-900 dark:border-white/10 dark:bg-[#161920] dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  <span className="font-mono">{def.section_key}</span>
                  <span
                    className={`font-mono text-[10px] ${
                      live.is_visible
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {live.is_visible ? 'Visible' : 'Hidden'}
                  </span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleSaveSectionCopy}
            className="glass-panel lg:col-span-8 rounded-xl p-6 space-y-4 h-fit"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-white/10">
              <h3 className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Edit Section:{' '}
                <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-zinc-800 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200">
                  {selectedKey}
                </span>
              </h3>
              <div className="flex flex-wrap items-center gap-4">
                <ToggleSwitch
                  checked={secVisible}
                  disabled={busyToggleKey === `section:${selectedKey}:is_visible`}
                  onChange={() => handleToggleSectionFlag('is_visible')}
                  label="Section Visible"
                />
                <ToggleSwitch
                  checked={secDescVisible}
                  disabled={busyToggleKey === `section:${selectedKey}:description_visible`}
                  onChange={() => handleToggleSectionFlag('description_visible')}
                  label="Show Description"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                Headline / Section Title
              </label>
              <input
                type="text"
                required
                value={secTitle}
                onChange={(e) => setSecTitle(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
            </div>

            {(() => {
              const badgeConfig = SECTION_BADGE_CONFIG[selectedKey];
              if (!badgeConfig) return null;
              return (
                <div className="cms-surface-subtle space-y-2.5 rounded-lg p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label
                      htmlFor="section-badge-text"
                      className="text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                    >
                      {badgeConfig.label}
                    </label>
                    <ToggleSwitch
                      checked={secBadgeVisible}
                      disabled={busyToggleKey === `section:${selectedKey}:badge_visible`}
                      onChange={() => handleToggleSectionFlag('badge_visible')}
                      label={badgeConfig.toggleLabel}
                    />
                  </div>
                  <input
                    id="section-badge-text"
                    type="text"
                    value={secBadgeText}
                    onChange={(e) => setSecBadgeText(e.target.value)}
                    placeholder={badgeConfig.placeholder}
                    className="cms-input w-full rounded-md px-3 py-2 text-xs font-mono"
                  />
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {badgeConfig.hint}
                  </p>
                </div>
              );
            })()}

            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                Subtitle / Role Line
              </label>
              <input
                type="text"
                value={secSubtitle}
                onChange={(e) => setSecSubtitle(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
              <EnhanceWithAiControl
                value={secSubtitle}
                fieldContext={`${selectedKey} section subtitle / role line`}
                defaultTone="concise"
                onApply={setSecSubtitle}
              />
            </div>

            <BlogRichEditor
              label="Bio / Intro Description"
              value={secDesc}
              onChange={setSecDesc}
              aiFieldContext={`${selectedKey} section bio / intro description`}
              minHeightClass="min-h-[150px]"
              allowImageUpload={false}
            />

            {(selectedKey === 'hero' || selectedKey === 'about' || Boolean(secImageUrl)) && (
              <div className="cms-surface-subtle space-y-3 rounded-lg p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Hero / Profile Media (Image, .mp3 Audio, .mp4 Video)
                    </h4>
                    <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      Uploads to <span className="font-mono text-zinc-800 dark:text-zinc-200">portfolio-assets/profile/</span> (max 50MB) and renders masked under <span className="font-mono">/media/</span> on the portfolio.
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={secImageVisible}
                    disabled={busyToggleKey === `section:${selectedKey}:image_visible`}
                    onChange={() => handleToggleSectionFlag('image_visible')}
                    label="Show Media"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={secImageUrl}
                    onChange={(e) => {
                      setSecImageUrl(e.target.value);
                      setUploadedMediaKind(null);
                    }}
                    placeholder="https://... or upload PNG, JPG, WEBP, GIF, MP3, MP4"
                    className="cms-input min-w-[220px] flex-1 rounded-md px-3 py-2 font-mono text-xs"
                  />

                  <input
                    ref={mediaInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,audio/mpeg,audio/mp3,video/mp4,.mp3,.mp4"
                    onChange={handleHeroMediaUpload}
                    className="hidden"
                  />

                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => mediaInputRef.current?.click()}
                    className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{uploadingMedia ? 'Uploading...' : 'Upload Media'}</span>
                  </button>

                  {secImageUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setSecImageUrl('');
                        setUploadedMediaKind(null);
                      }}
                      className="cms-btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-2 text-xs hover:text-red-600 dark:hover:text-red-400"
                      title="Clear media URL"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                {secImageUrl.trim() && (() => {
                  const previewKind = uploadedMediaKind || getMediaKindFromUrl(secImageUrl);
                  return (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {previewKind === 'video' ? (
                          <Film className="h-3.5 w-3.5" />
                        ) : previewKind === 'audio' ? (
                          <Music className="h-3.5 w-3.5" />
                        ) : (
                          <ImageIcon className="h-3.5 w-3.5" />
                        )}
                        <span>Live {previewKind.toUpperCase()} preview</span>
                      </div>

                      {previewKind === 'video' ? (
                        <video
                          src={secImageUrl.trim()}
                          controls
                          muted
                          playsInline
                          className="max-h-64 w-full rounded-lg border border-zinc-200 bg-black object-contain dark:border-white/10"
                        />
                      ) : previewKind === 'audio' ? (
                        <div className="rounded-lg border border-zinc-200 bg-white p-3 dark:border-white/10 dark:bg-[#161920]">
                          <audio src={secImageUrl.trim()} controls className="w-full" />
                        </div>
                      ) : (
                        <img
                          src={secImageUrl.trim()}
                          alt="Hero Media Preview"
                          className="max-h-64 w-full rounded-lg border border-zinc-200 bg-white object-cover dark:border-white/10 dark:bg-[#0F1115]"
                        />
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingSection}
                className="cms-btn-primary inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingSection ? 'Saving...' : 'Save Section Copy'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SKILLS EDITOR */}
      {panel === 'skills' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSaveSkill}
            className="glass-panel lg:col-span-4 rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {editingSkillId ? 'Edit Skill' : 'Add Skill'}
            </h3>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Skill Name</label>
              <input
                type="text"
                required
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
                placeholder="Rust"
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Category</label>
              <input
                type="text"
                required
                value={skillCat}
                onChange={(e) => setSkillCat(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Display Order</label>
              <input
                type="number"
                value={skillOrder}
                onChange={(e) => setSkillOrder(Number(e.target.value))}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="pt-1">
              <ToggleSwitch
                checked={skillVisible}
                onChange={() => setSkillVisible((v) => !v)}
                label="Item Visible"
              />
            </div>
            <div className="flex gap-2 pt-2">
              {editingSkillId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingSkillId(null);
                    setSkillName('');
                  }}
                  className="cms-btn-secondary rounded-md px-3 py-2 text-xs"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                className="cms-btn-primary flex-1 rounded-md px-4 py-2 text-xs font-semibold"
              >
                {editingSkillId ? 'Update Skill' : 'Add Skill'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-8 space-y-2.5">
            {skills.map((sk) => (
              <div
                key={sk.id}
                className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3"
              >
                <div>
                  <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{sk.name}</span>
                  <span className="ml-3 font-mono text-xs text-zinc-500 dark:text-zinc-400">
                    {sk.category} · #{sk.display_order}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <ToggleSwitch
                    checked={sk.is_visible}
                    disabled={busyToggleKey === `skill:${sk.id}`}
                    onChange={() => handleToggleSkillVisible(sk)}
                    label="Item Visible"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSkillId(sk.id);
                      setSkillName(sk.name);
                      setSkillCat(sk.category);
                      setSkillOrder(sk.display_order);
                      setSkillVisible(sk.is_visible);
                    }}
                    className="cms-btn-secondary rounded p-1.5"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  {confirmDeleteId === sk.id ? (
                    <button
                      type="button"
                      onClick={() => handleDelete('skills', sk.id)}
                      className="rounded border border-red-500/30 bg-red-500/15 px-2 py-1 font-mono text-[11px] text-red-700 dark:text-red-300"
                    >
                      Confirm
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(sk.id)}
                      className="cms-btn-secondary rounded p-1.5 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* EXPERIENCE EDITOR */}
      {panel === 'experience' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSaveExp}
            className="glass-panel lg:col-span-5 rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {editingExpId ? 'Edit Experience' : 'Add Experience'}
            </h3>
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Role</label>
              <input
                type="text"
                required
                value={expRole}
                onChange={(e) => setExpRole(e.target.value)}
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">Company</label>
                <input
                  type="text"
                  required
                  value={expCompany}
                  onChange={(e) => setExpCompany(e.target.value)}
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">Location</label>
                <input
                  type="text"
                  value={expLocation}
                  onChange={(e) => setExpLocation(e.target.value)}
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">Start</label>
                <input
                  type="text"
                  required
                  value={expStart}
                  onChange={(e) => setExpStart(e.target.value)}
                  placeholder="2023-04"
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">End</label>
                <input
                  type="text"
                  disabled={expCurrent}
                  value={expEnd}
                  onChange={(e) => setExpEnd(e.target.value)}
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs disabled:opacity-40"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">Order</label>
                <input
                  type="number"
                  value={expOrder}
                  onChange={(e) => setExpOrder(Number(e.target.value))}
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={expCurrent}
                onChange={(e) => setExpCurrent(e.target.checked)}
                className="accent-zinc-900 dark:accent-zinc-200"
              />
              <span>Current Role</span>
            </label>
            <BlogRichEditor
              label="Summary"
              value={expSummary}
              onChange={setExpSummary}
              aiFieldContext={`Experience role summary${expRole ? ` for ${expRole}` : ''}${expCompany ? ` at ${expCompany}` : ''}`}
              aiDefaultTone="executive"
              minHeightClass="min-h-[130px]"
              allowImageUpload={false}
            />
            <BlogRichEditor
              label="Highlights (bullets or one line per item)"
              value={expHighlights}
              onChange={setExpHighlights}
              aiFieldContext="Experience impact highlights (return concise bullet points)"
              aiDefaultTone="technical"
              minHeightClass="min-h-[140px]"
              allowImageUpload={false}
            />
            <SkillCombobox
              label="Linked Skills (experience_skills junction)"
              selected={expSkills}
              onChange={setExpSkills}
              defaultCategory="Operating Systems"
              placeholder="Search or create skills used in this role..."
            />
            <div className="flex flex-wrap gap-4 pt-1">
              <ToggleSwitch
                checked={expVisible}
                onChange={() => setExpVisible((v) => !v)}
                label="Item Visible"
              />
              <ToggleSwitch
                checked={expDescVisible}
                onChange={() => setExpDescVisible((v) => !v)}
                label="Show Description"
              />
            </div>
            <div className="flex gap-2 pt-2">
              {editingExpId && (
                <button
                  type="button"
                  onClick={resetExpForm}
                  className="cms-btn-secondary rounded-md px-3 py-2 text-xs"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                className="cms-btn-primary flex-1 rounded-md px-4 py-2 text-xs font-semibold"
              >
                {editingExpId ? 'Update Role' : 'Add Role'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {experience.map((item) => (
              <div
                key={item.id}
                className="glass-panel flex flex-col justify-between gap-3 rounded-xl p-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{item.role}</h4>
                    <p className="font-mono text-xs text-zinc-600 dark:text-zinc-400">
                      {item.company || item.organization} · {formatExperiencePeriod(item)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingExpId(item.id);
                        setExpRole(item.role);
                        setExpCompany(item.company || item.organization || '');
                        setExpLocation(item.location || '');
                        setExpStart(item.start_date);
                        setExpEnd(item.end_date || '');
                        setExpCurrent(Boolean(item.is_current));
                        setExpSummary(item.summary || '');
                        setExpHighlights(
                          Array.isArray(item.highlights) ? item.highlights.join('\n') : ''
                        );
                        setExpSkills([]);
                        void loadLinkedSkillNames(
                          { table: 'experience_skills', fkColumn: 'experience_id' },
                          item.id
                        ).then((names) => {
                          if (names) setExpSkills(names);
                        });
                        setExpOrder(item.display_order);
                        setExpVisible(item.is_visible);
                        setExpDescVisible(item.description_visible);
                      }}
                      className="cms-btn-secondary rounded p-1.5"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    {confirmDeleteId === item.id ? (
                      <button
                        type="button"
                        onClick={() => handleDelete('experience', item.id)}
                        className="rounded border border-red-500/30 bg-red-500/15 px-2 py-1 font-mono text-[11px] text-red-700 dark:text-red-300"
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
                <div className="flex flex-wrap gap-4 border-t border-zinc-200 pt-3 dark:border-white/10">
                  <ToggleSwitch
                    checked={item.is_visible}
                    disabled={busyToggleKey === `exp:${item.id}:is_visible`}
                    onChange={() => handleToggleExp(item, 'is_visible')}
                    label="Item Visible"
                  />
                  <ToggleSwitch
                    checked={item.description_visible}
                    disabled={busyToggleKey === `exp:${item.id}:description_visible`}
                    onChange={() => handleToggleExp(item, 'description_visible')}
                    label="Show Description"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CV SCRUBBER & PUBLISHER */}
      {panel === 'cv' && <CvManager />}
    </div>
  );
}
