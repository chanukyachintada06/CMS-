import { useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Award,
  CheckCircle2,
  Eye,
  FolderKanban,
  Inbox,
  Lock,
  MailOpen,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  UserCog,
} from 'lucide-react';
import {
  DEFAULT_SITE_SECTIONS,
  type Achievement,
  type Project,
  type SiteSection,
  type Skill,
} from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { ToggleSwitch } from '@/components/ToggleSwitch';

type Workspace = 'visibility' | 'projects' | 'achievements' | 'profile' | 'inbox';
type ProfilePanel = 'bio' | 'skills' | 'cv';

interface SandboxMessage {
  id: string;
  channel: 'mail' | 'contact_form';
  sender_name: string;
  sender_email: string;
  subject: string;
  body_text: string;
  is_read: boolean;
  is_archived: boolean;
  created_at: string;
}

const INITIAL_PROJECTS: Project[] = [
  {
    id: 'preview-proj-1',
    title: 'QuorumKV Distributed Ledger',
    slug: 'quorumkv-ledger',
    summary: 'Raft-backed key-value storage engine with deterministic snapshots and sub-4ms p99 reads.',
    short_description:
      'Raft-backed key-value storage engine with deterministic snapshots and sub-4ms p99 reads.',
    category: 'Distributed Systems',
    status: 'Production',
    tech_stack: ['Go', 'Rust', 'gRPC', 'PostgreSQL'],
    is_featured: true,
    is_published: true,
    is_visible: true,
    description_visible: true,
    sort_order: 1,
    display_order: 1,
  },
  {
    id: 'preview-proj-2',
    title: 'EdgeTrace Telemetry Gateway',
    slug: 'edgetrace-gateway',
    summary: 'High-throughput OpenTelemetry ingestion proxy handling 180k spans/sec on edge workers.',
    short_description:
      'High-throughput OpenTelemetry ingestion proxy handling 180k spans/sec on edge workers.',
    category: 'Edge Infrastructure',
    status: 'Production',
    tech_stack: ['TypeScript', 'Cloudflare Workers', 'ClickHouse'],
    is_featured: true,
    is_published: true,
    is_visible: true,
    description_visible: true,
    sort_order: 2,
    display_order: 2,
  },
  {
    id: 'preview-proj-3',
    title: 'SchemaGuard Migration Verifier',
    slug: 'schemaguard-cli',
    summary: 'Zero-downtime Postgres migration static analyzer and lock-contention simulator.',
    short_description:
      'Zero-downtime Postgres migration static analyzer and lock-contention simulator.',
    category: 'Developer Tooling',
    status: 'Open Source',
    tech_stack: ['TypeScript', 'PostgreSQL', 'AST'],
    is_featured: false,
    is_published: false,
    is_visible: false,
    description_visible: true,
    sort_order: 3,
    display_order: 3,
  },
];

const INITIAL_ACHIEVEMENTS: Achievement[] = [
  {
    id: 'preview-ach-1',
    category: 'achievement',
    title: '99.995% Multi-Region Failover SLA Milestone',
    issuer: 'Platform Reliability Engineering',
    date_label: '2026',
    description:
      'Led active-active storage cutover reducing tail read latency by 42% across three cloud regions.',
    is_visible: true,
    description_visible: true,
    display_order: 1,
  },
  {
    id: 'preview-ach-2',
    category: 'publication',
    title: 'Deterministic Compaction Scheduling for Write-Heavy Workloads',
    issuer: 'Systems Engineering Monograph',
    date_label: '2025',
    description:
      'Technical paper analyzing bounded write amplification in LSM-tree storage nodes.',
    is_visible: true,
    description_visible: true,
    display_order: 2,
  },
  {
    id: 'preview-ach-3',
    category: 'certification',
    title: 'AWS Certified Solutions Architect — Professional',
    issuer: 'Amazon Web Services',
    date_label: '2025',
    description:
      'Validated multi-account network topology, KMS envelope encryption, and fault-tolerant compute design.',
    is_visible: true,
    description_visible: false,
    display_order: 3,
  },
];

const INITIAL_SKILLS: Skill[] = [
  {
    id: 'preview-sk-1',
    name: 'TypeScript',
    category: 'Languages & Runtimes',
    is_visible: true,
    display_order: 1,
    sort_order: 1,
  },
  {
    id: 'preview-sk-2',
    name: 'Go',
    category: 'Languages & Runtimes',
    is_visible: true,
    display_order: 2,
    sort_order: 2,
  },
  {
    id: 'preview-sk-3',
    name: 'PostgreSQL',
    category: 'Data & Storage',
    is_visible: true,
    display_order: 3,
    sort_order: 3,
  },
  {
    id: 'preview-sk-4',
    name: 'Supabase RLS',
    category: 'Cloud & Security',
    is_visible: true,
    display_order: 4,
    sort_order: 4,
  },
];

const INITIAL_MESSAGES: SandboxMessage[] = [
  {
    id: 'preview-msg-1',
    channel: 'mail',
    sender_name: 'Elena Vance',
    sender_email: 'elena.vance@example.org',
    subject: 'Staff Distributed Systems Architecture Advisory',
    body_text:
      'Hello Chanukya,\n\nWe reviewed your QuorumKV write-up and would like to discuss a 6-week advisory engagement on deterministic replication.\n\nBest regards,\nElena Vance',
    is_read: false,
    is_archived: false,
    created_at: new Date().toISOString(),
  },
  {
    id: 'preview-msg-2',
    channel: 'contact_form',
    sender_name: 'Marcus Chen',
    sender_email: 'm.chen@example.net',
    subject: 'Speaking Invitation — Systems Conf 2026',
    body_text:
      'Hi Chanukya,\n\nWould you be available to give a 35-minute technical talk on zero-downtime Postgres schema governance?',
    is_read: true,
    is_archived: false,
    created_at: new Date(Date.now() - 86400000).toISOString(),
  },
];

interface CmsPreviewSandboxProps {
  onExitPreview: () => void;
}

export function CmsPreviewSandbox({ onExitPreview }: CmsPreviewSandboxProps) {
  const { pushToast } = useComposer();
  const [workspace, setWorkspace] = useState<Workspace>('visibility');

  // Local non-persistent sandbox state
  const [sections, setSections] = useState<SiteSection[]>(() =>
    DEFAULT_SITE_SECTIONS.map((s) => ({ ...s }))
  );
  const [projects, setProjects] = useState<Project[]>(INITIAL_PROJECTS);
  const [achievements, setAchievements] = useState<Achievement[]>(INITIAL_ACHIEVEMENTS);
  const [skills, setSkills] = useState<Skill[]>(INITIAL_SKILLS);
  const [messages, setMessages] = useState<SandboxMessage[]>(INITIAL_MESSAGES);

  // Profile sub-tab state
  const [profilePanel, setProfilePanel] = useState<ProfilePanel>('bio');
  const [selectedSectionKey, setSelectedSectionKey] = useState('hero');
  const activeSection =
    sections.find((s) => s.section_key === selectedSectionKey) || sections[0];
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillCategory, setNewSkillCategory] = useState('Backend & Systems');

  // Inbox state
  const [inboxSearch, setInboxSearch] = useState('');
  const [selectedMsgId, setSelectedMsgId] = useState<string>(INITIAL_MESSAGES[0].id);

  // Quick add project inline toggle
  const [addingProject, setAddingProject] = useState(false);
  const [newProjTitle, setNewProjTitle] = useState('');
  const [newProjCategory, setNewProjCategory] = useState('Distributed Systems');
  const [newProjSummary, setNewProjSummary] = useState('');

  const toggleSectionField = (
    id: string,
    field: 'is_visible' | 'description_visible'
  ) => {
    setSections((prev) =>
      prev.map((row) =>
        row.id === id ? { ...row, [field]: !row[field] } : row
      )
    );
    pushToast('info', 'Preview toggle updated locally (sign in to persist).');
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    setSections((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[target];
      copy[target] = temp;
      return copy.map((item, idx) => ({ ...item, display_order: idx + 1 }));
    });
    pushToast('info', 'Section order updated in preview.');
  };

  const toggleProjectField = (
    id: string,
    field: 'is_visible' | 'description_visible' | 'is_featured'
  ) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === id ? { ...p, [field]: !p[field] } : p))
    );
    pushToast('info', 'Project setting toggled in preview.');
  };

  const handleAddPreviewProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjTitle.trim()) return;
    const item: Project = {
      id: `preview-proj-${Date.now()}`,
      title: newProjTitle.trim(),
      summary: newProjSummary.trim() || 'Sandbox preview architecture entry.',
      short_description:
        newProjSummary.trim() || 'Sandbox preview architecture entry.',
      category: newProjCategory.trim() || 'Engineering',
      status: 'Draft',
      tech_stack: ['TypeScript', 'PostgreSQL'],
      is_featured: false,
      is_published: true,
      is_visible: true,
      description_visible: true,
      sort_order: projects.length + 1,
      display_order: projects.length + 1,
    };
    setProjects((prev) => [...prev, item]);
    setNewProjTitle('');
    setNewProjSummary('');
    setAddingProject(false);
    pushToast('success', 'Project added to local CMS preview.');
  };

  const toggleAchievementField = (
    id: string,
    field: 'is_visible' | 'description_visible'
  ) => {
    setAchievements((prev) =>
      prev.map((a) => (a.id === id ? { ...a, [field]: !a[field] } : a))
    );
    pushToast('info', 'Achievement visibility toggled in preview.');
  };

  const handleAddPreviewSkill = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSkillName.trim()) return;
    const nextOrder = skills.length + 1;
    setSkills((prev) => [
      ...prev,
      {
        id: `preview-sk-${Date.now()}`,
        name: newSkillName.trim(),
        category: newSkillCategory.trim() || 'Core Engineering',
        is_visible: true,
        display_order: nextOrder,
        sort_order: nextOrder,
      },
    ]);
    setNewSkillName('');
    pushToast('success', 'Skill added to local preview.');
  };

  const filteredMessages = messages.filter((m) => {
    if (m.is_archived) return false;
    const q = inboxSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      m.sender_name.toLowerCase().includes(q) ||
      m.sender_email.toLowerCase().includes(q) ||
      m.subject.toLowerCase().includes(q)
    );
  });

  const activeMessage =
    messages.find((m) => m.id === selectedMsgId) || filteredMessages[0] || null;

  return (
    <div className="space-y-8">
      {/* Preview Mode Notice */}
      <div className="glass-panel flex flex-col justify-between gap-4 rounded-xl p-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
          <div>
            <p className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              UI Preview Mode (Read-Only Sandbox)
            </p>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Explore all 5 CMS workspaces interactively with sample data. Changes stay in
              browser memory only — sign in with Supabase Auth to edit live portfolio records.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onExitPreview}
          className="cms-btn-primary inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold"
        >
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Sign In to Live CMS</span>
        </button>
      </div>

      {/* Header + 5 Workspace Tabs */}
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-200 pb-6 dark:border-white/10">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Portfolio CMS
          </h1>
          <p className="mt-1 font-mono text-xs text-zinc-500 dark:text-zinc-400">
            Sandbox Preview · Sample state only (no database writes)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['visibility', 'Visibility & Layout', SlidersHorizontal],
              ['projects', 'Projects', FolderKanban],
              ['achievements', 'Achievements & Publications', Award],
              ['profile', 'Profile, Bio & Skills', UserCog],
              ['inbox', 'In-Site Mail Inbox', Inbox],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setWorkspace(key)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === key ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: VISIBILITY & LAYOUT */}
      {workspace === 'visibility' && (
        <div className="space-y-4">
          <div className="glass-panel rounded-xl p-5">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Master Visibility &amp; Section Order
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Toggle entire sections, navigation links, or body descriptions on/off.
            </p>
          </div>

          <div className="space-y-3">
            {sections.map((section, idx) => (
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
                    <span className="truncate">{section.subtitle || 'Section'}</span>
                  </div>
                  <h3 className="mt-1 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {section.title}
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-5 shrink-0">
                  <ToggleSwitch
                    checked={section.is_visible}
                    onChange={() => toggleSectionField(section.id, 'is_visible')}
                    label="Section Visible"
                  />
                  <ToggleSwitch
                    checked={section.description_visible}
                    onChange={() =>
                      toggleSectionField(section.id, 'description_visible')
                    }
                    label="Show Description"
                  />
                  <div className="flex items-center gap-1 border-l border-zinc-200 pl-4 dark:border-white/10">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, -1)}
                      className="cms-btn-secondary rounded p-1.5 disabled:opacity-30"
                      aria-label={`Move ${section.title} up`}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === sections.length - 1}
                      onClick={() => moveSection(idx, 1)}
                      className="cms-btn-secondary rounded p-1.5 disabled:opacity-30"
                      aria-label={`Move ${section.title} down`}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: PROJECTS */}
      {workspace === 'projects' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-white/10">
            <div>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Projects Manager ({projects.length})
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Toggle item visibility, description visibility, and featured placement.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAddingProject((v) => !v)}
              className="cms-btn-primary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{addingProject ? 'Close Form' : 'New Project'}</span>
            </button>
          </div>

          {addingProject && (
            <form
              onSubmit={handleAddPreviewProject}
              className="glass-panel rounded-xl p-5 space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs text-zinc-600 dark:text-zinc-400">Title</label>
                  <input
                    type="text"
                    required
                    value={newProjTitle}
                    onChange={(e) => setNewProjTitle(e.target.value)}
                    placeholder="VectorShard Engine"
                    className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-600 dark:text-zinc-400">Category</label>
                  <input
                    type="text"
                    value={newProjCategory}
                    onChange={(e) => setNewProjCategory(e.target.value)}
                    className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">Short Description</label>
                <input
                  type="text"
                  value={newProjSummary}
                  onChange={(e) => setNewProjSummary(e.target.value)}
                  placeholder="Concise engineering overview..."
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="cms-btn-primary rounded-md px-4 py-2 text-xs font-semibold"
                >
                  Add to Preview
                </button>
              </div>
            </form>
          )}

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
                          : 'text-amber-700 dark:text-amber-300'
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
                    onChange={() => toggleProjectField(p.id, 'is_visible')}
                    label="Item Visible"
                  />
                  <ToggleSwitch
                    checked={p.description_visible}
                    onChange={() => toggleProjectField(p.id, 'description_visible')}
                    label="Show Description"
                  />
                  <button
                    type="button"
                    onClick={() => toggleProjectField(p.id, 'is_featured')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-mono text-[11px] ${
                      p.is_featured ? 'cms-tab-active' : 'cms-tab'
                    }`}
                  >
                    <Star className="h-3 w-3" />
                    <span>Featured</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: ACHIEVEMENTS & PUBLICATIONS */}
      {workspace === 'achievements' && (
        <div className="space-y-3">
          {achievements.map((item) => (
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
                  <span>·</span>
                  <span>{item.issuer}</span>
                  <span>·</span>
                  <span>{item.date_label}</span>
                </div>
                <h4 className="mt-1 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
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
                  onChange={() => toggleAchievementField(item.id, 'is_visible')}
                  label="Item Visible"
                />
                <ToggleSwitch
                  checked={item.description_visible}
                  onChange={() =>
                    toggleAchievementField(item.id, 'description_visible')
                  }
                  label="Show Description"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 4: PROFILE, BIO & SKILLS */}
      {workspace === 'profile' && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 pb-4 dark:border-white/10">
            {(
              [
                ['bio', 'Hero, About & Section Copy'],
                ['skills', `Skills (${skills.length})`],
                ['cv', 'CV (.docx Scrubber & Publisher)'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setProfilePanel(key)}
                className={`whitespace-nowrap rounded-md px-3.5 py-1.5 font-mono text-xs ${
                  profilePanel === key ? 'cms-tab-active' : 'cms-tab'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {profilePanel === 'bio' && activeSection && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-4 space-y-1.5">
                {sections.map((s) => (
                  <button
                    key={s.section_key}
                    type="button"
                    onClick={() => setSelectedSectionKey(s.section_key)}
                    className={`flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-xs transition-engineered ${
                      selectedSectionKey === s.section_key
                        ? 'border-zinc-900 bg-zinc-100 text-zinc-900 dark:border-white/30 dark:bg-white/[0.08] dark:text-zinc-100'
                        : 'border-zinc-200 bg-white text-zinc-500 hover:text-zinc-900 dark:border-white/10 dark:bg-[#161920] dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    <span className="font-mono">{s.section_key}</span>
                    <span
                      className={`font-mono text-[10px] ${
                        s.is_visible
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {s.is_visible ? 'Visible' : 'Hidden'}
                    </span>
                  </button>
                ))}
              </div>

              <div className="glass-panel lg:col-span-8 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-white/10">
                  <h3 className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Edit Section:{' '}
                    <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-zinc-800 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200">
                      {activeSection.section_key}
                    </span>
                  </h3>
                  <div className="flex flex-wrap items-center gap-4">
                    <ToggleSwitch
                      checked={activeSection.is_visible}
                      onChange={() =>
                        toggleSectionField(activeSection.id, 'is_visible')
                      }
                      label="Section Visible"
                    />
                    <ToggleSwitch
                      checked={activeSection.description_visible}
                      onChange={() =>
                        toggleSectionField(activeSection.id, 'description_visible')
                      }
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
                    value={activeSection.title}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSections((prev) =>
                        prev.map((row) =>
                          row.id === activeSection.id ? { ...row, title: val } : row
                        )
                      );
                    }}
                    className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                    Subtitle / Role Line
                  </label>
                  <input
                    type="text"
                    value={activeSection.subtitle || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSections((prev) =>
                        prev.map((row) =>
                          row.id === activeSection.id
                            ? { ...row, subtitle: val }
                            : row
                        )
                      );
                    }}
                    className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                    Bio / Intro Description
                  </label>
                  <textarea
                    rows={3}
                    value={activeSection.description || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSections((prev) =>
                        prev.map((row) =>
                          row.id === activeSection.id
                            ? { ...row, description: val }
                            : row
                        )
                      );
                    }}
                    className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>
          )}

          {profilePanel === 'skills' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={handleAddPreviewSkill}
                className="glass-panel lg:col-span-4 rounded-xl p-5 space-y-3 h-fit"
              >
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Add Skill</h3>
                <div>
                  <label className="block text-xs text-zinc-600 dark:text-zinc-400">Skill Name</label>
                  <input
                    type="text"
                    required
                    value={newSkillName}
                    onChange={(e) => setNewSkillName(e.target.value)}
                    placeholder="Rust"
                    className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-600 dark:text-zinc-400">Category</label>
                  <input
                    type="text"
                    value={newSkillCategory}
                    onChange={(e) => setNewSkillCategory(e.target.value)}
                    className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="cms-btn-primary w-full rounded-md px-4 py-2 text-xs font-semibold"
                >
                  Add Skill to Preview
                </button>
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
                    <ToggleSwitch
                      checked={sk.is_visible}
                      onChange={() =>
                        setSkills((prev) =>
                          prev.map((row) =>
                            row.id === sk.id
                              ? { ...row, is_visible: !row.is_visible }
                              : row
                          )
                        )
                      }
                      label="Item Visible"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {profilePanel === 'cv' && (
            <div className="glass-panel rounded-xl p-6 space-y-3">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                CV (.docx) Privacy Scrubber &amp; Publisher
              </h3>
              <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Client-side DOCX parsing converts uploaded resumes to HTML, automatically
                redacts phone numbers, personal email addresses, PIN codes, and custom
                blocklist terms, and previews an audit log before publishing to `/cv`. Sign in
                with Supabase Auth to upload and publish a live CV.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: IN-SITE MAIL INBOX */}
      {workspace === 'inbox' && (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
              Sample Sandbox Messages ({filteredMessages.length})
            </p>
            <div className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500 dark:text-zinc-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={inboxSearch}
                onChange={(e) => setInboxSearch(e.target.value)}
                placeholder="Search sample inbox..."
                className="cms-input w-full rounded-md py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-2">
              {filteredMessages.map((msg) => {
                const isSelected = activeMessage?.id === msg.id;
                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => {
                      setSelectedMsgId(msg.id);
                      setMessages((prev) =>
                        prev.map((m) =>
                          m.id === msg.id ? { ...m, is_read: true } : m
                        )
                      );
                    }}
                    className={`glass-panel flex w-full flex-col rounded-xl p-4 text-left transition-engineered ${
                      isSelected
                        ? 'border-zinc-900 bg-zinc-50 dark:border-white/30 dark:bg-white/[0.06]'
                        : 'hover:border-zinc-300 dark:hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        {!msg.is_read && (
                          <span
                            aria-label="Unread"
                            className="h-2 w-2 rounded-full bg-zinc-900 dark:bg-zinc-100"
                          />
                        )}
                        <span>
                          {msg.channel === 'mail' ? 'In-Site Mail' : 'Contact Form'}
                        </span>
                      </span>
                      <span className="tabular-nums">
                        {new Date(msg.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="mt-1.5 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {msg.subject}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-xs text-zinc-500 dark:text-zinc-400">
                      {msg.sender_name} · {msg.sender_email}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-7">
              {activeMessage ? (
                <div className="glass-panel rounded-xl p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-white/10">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {activeMessage.channel === 'mail'
                          ? 'In-Site Mail'
                          : 'Contact Form'}{' '}
                        · {new Date(activeMessage.created_at).toLocaleDateString()}
                      </p>
                      <h3 className="mt-1 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                        {activeMessage.subject}
                      </h3>
                      <p className="mt-1 font-mono text-xs text-zinc-500 dark:text-zinc-400">
                        From: {activeMessage.sender_name} &lt;{activeMessage.sender_email}
                        &gt;
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setMessages((prev) =>
                            prev.map((m) =>
                              m.id === activeMessage.id
                                ? { ...m, is_read: !m.is_read }
                                : m
                            )
                          )
                        }
                        className="cms-btn-secondary inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs"
                      >
                        {activeMessage.is_read ? (
                          <MailOpen className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                        )}
                        <span>{activeMessage.is_read ? 'Mark Unread' : 'Mark Read'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMessages((prev) =>
                            prev.map((m) =>
                              m.id === activeMessage.id
                                ? { ...m, is_archived: true }
                                : m
                            )
                          );
                          pushToast('info', 'Message archived in sandbox preview.');
                        }}
                        className="cms-btn-secondary inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        <span>Archive</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMessages((prev) =>
                            prev.filter((m) => m.id !== activeMessage.id)
                          );
                          pushToast('info', 'Message removed from sandbox preview.');
                        }}
                        className="cms-btn-secondary rounded p-1.5 hover:text-red-600 dark:hover:text-red-400"
                        title="Remove message"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                    {activeMessage.body_text}
                  </p>
                </div>
              ) : (
                <div className="glass-panel rounded-xl p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  No sample messages remaining in preview.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
