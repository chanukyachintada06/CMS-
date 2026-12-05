import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  RefreshCw,
  Shield,
} from 'lucide-react';
import {
  B2StorageError,
  fetchB2ConfigStatus,
  getBackupDownloadUrlInB2,
  isMissingB2SchemaError,
  listCmsBackupsInB2,
  normalizeB2EndpointUrl,
  saveB2Config,
  triggerCmsBackupToB2,
} from '@/lib/b2';
import { getErrorMessage, recordAdminAuditLog } from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import type { B2BackupItem, B2ConfigStatus } from '@/types/portfolio';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(value?: string | null): string {
  if (!value) return 'Never';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
}

export function B2StorageBackupSection() {
  const { pushToast } = useComposer();

  const [status, setStatus] = useState<B2ConfigStatus>({
    is_configured: false,
    bucket_name: '',
    endpoint: '',
    public_base_url: '',
    updated_at: null,
  });
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);

  // Credentials form state (secrets never prefilled)
  const [keyId, setKeyId] = useState('');
  const [appKey, setAppKey] = useState('');
  const [showAppKey, setShowAppKey] = useState(false);
  const [bucketName, setBucketName] = useState('');
  const [endpoint, setEndpoint] = useState('https://s3.us-west-004.backblazeb2.com');
  const [publicBaseUrl, setPublicBaseUrl] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  // Backups state
  const [backups, setBackups] = useState<B2BackupItem[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [runningBackup, setRunningBackup] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [lastBackupSummary, setLastBackupSummary] = useState<string | null>(null);

  const loadBackups = useCallback(
    async (silent = false) => {
      setLoadingBackups(true);
      try {
        const list = await listCmsBackupsInB2();
        setBackups(list);
      } catch (err) {
        if (!silent) {
          pushToast('error', getErrorMessage(err, 'Failed to list Backblaze B2 backups.'));
        }
      } finally {
        setLoadingBackups(false);
      }
    },
    [pushToast]
  );

  const loadConfig = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const cfg = await fetchB2ConfigStatus();
      setStatus(cfg);
      setSchemaMissing(false);
      if (cfg.bucket_name) setBucketName(cfg.bucket_name);
      if (cfg.endpoint) setEndpoint(cfg.endpoint);
      if (cfg.public_base_url) setPublicBaseUrl(cfg.public_base_url);
      if (cfg.is_configured) {
        void loadBackups(true);
      }
    } catch (err) {
      if (isMissingB2SchemaError(err)) {
        setSchemaMissing(true);
      } else {
        pushToast('error', getErrorMessage(err, 'Failed to check Backblaze B2 status.'));
      }
    } finally {
      setLoadingStatus(false);
    }
  }, [loadBackups, pushToast]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKeyId = keyId.trim();
    const cleanAppKey = appKey.trim();
    const cleanBucket = bucketName.trim();
    const cleanEndpoint = normalizeB2EndpointUrl(endpoint);

    if (!cleanKeyId || !cleanAppKey || !cleanBucket || !cleanEndpoint) {
      pushToast('error', 'Key ID, Application Key, Bucket Name, and S3 Endpoint are required.');
      return;
    }

    setSavingConfig(true);
    try {
      const normalized = await saveB2Config({
        keyId: cleanKeyId,
        appKey: cleanAppKey,
        bucketName: cleanBucket,
        endpoint: cleanEndpoint,
        publicBaseUrl,
      });
      setKeyId('');
      setAppKey('');
      setShowAppKey(false);
      setBucketName(cleanBucket);
      setEndpoint(normalized.endpoint);
      setPublicBaseUrl(normalized.publicBaseUrl);
      setStatus({
        is_configured: true,
        bucket_name: cleanBucket,
        endpoint: normalized.endpoint,
        public_base_url: normalized.publicBaseUrl,
        updated_at: new Date().toISOString(),
      });
      setSchemaMissing(false);
      pushToast('success', 'Backblaze B2 credentials encrypted and saved in Supabase Vault.');

      try {
        const refreshed = await fetchB2ConfigStatus();
        setStatus(refreshed);
        if (refreshed.bucket_name) setBucketName(refreshed.bucket_name);
        if (refreshed.endpoint) setEndpoint(refreshed.endpoint);
        if (refreshed.public_base_url) setPublicBaseUrl(refreshed.public_base_url);
        if (refreshed.is_configured) {
          void loadBackups(true);
        }
      } catch (refreshErr) {
        pushToast(
          'info',
          `Credentials saved, but status re-check returned: ${getErrorMessage(refreshErr, 're-run 202612050005_blog_scheduling_and_b2.sql')}`
        );
      }
    } catch (err) {
      if (isMissingB2SchemaError(err)) {
        setSchemaMissing(true);
      }
      pushToast('error', getErrorMessage(err, 'Failed to save Backblaze B2 configuration.'));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleBackupNow = async () => {
    setRunningBackup(true);
    try {
      const res = await triggerCmsBackupToB2();
      const totalRows = Object.values(res.rowCounts).reduce((sum, n) => sum + n, 0);
      setLastBackupSummary(
        `Saved ${res.fileName} (${formatBytes(res.sizeBytes)}, ${totalRows} rows exported)`
      );
      void recordAdminAuditLog({
        action: 'cms_backup_b2',
        targetTable: 'backblaze_b2',
        details: `Created full CMS backup "${res.key}" (${formatBytes(res.sizeBytes)})`,
      });
      pushToast('success', `CMS snapshot uploaded to Backblaze B2: ${res.fileName}`);
      await loadBackups(true);
    } catch (err) {
      if (err instanceof B2StorageError && err.code === 'B2_NOT_CONFIGURED') {
        pushToast('error', 'Configure Backblaze B2 credentials first.');
      } else {
        pushToast('error', getErrorMessage(err, 'CMS backup failed.'));
      }
    } finally {
      setRunningBackup(false);
    }
  };

  const handleDownloadBackup = async (key: string) => {
    setDownloadingKey(key);
    try {
      const signedUrl = await getBackupDownloadUrlInB2(key);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Could not generate backup download URL.'));
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <section className="glass-panel rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-white/10">
        <div className="flex items-center gap-2.5">
          <HardDrive className="h-4 w-4 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Backblaze B2 Storage &amp; Backups
            </h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Vault-encrypted S3 credentials for blog media uploads and one-click full CMS snapshots.
            </p>
          </div>
        </div>

        {loadingStatus ? (
          <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
            Checking Vault...
          </span>
        ) : status.is_configured ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/25 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] text-emerald-800 dark:border-emerald-400/25 dark:text-emerald-300">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            <span>Configured ({status.bucket_name})</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[11px] text-amber-800 dark:text-amber-300">
            <span>Not Configured</span>
          </span>
        )}
      </div>

      {schemaMissing && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200">
          Run{' '}
          <code className="font-mono">
            supabase/migrations/202612050005_blog_scheduling_and_b2.sql
          </code>{' '}
          in Supabase SQL Editor to enable Backblaze B2 Vault RPCs.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Vault Credentials Form */}
        <form onSubmit={handleSaveConfig} className="lg:col-span-6 space-y-3">
          <div className="cms-surface-subtle space-y-1.5 rounded-lg p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Active Bucket
              </span>
              <span className="font-mono text-[11px] text-zinc-900 dark:text-zinc-100">
                {status.is_configured ? status.bucket_name : 'None'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Last Updated
              </span>
              <span className="font-mono text-[11px] text-zinc-900 dark:text-zinc-100">
                {status.is_configured ? formatDate(status.updated_at) : 'Not saved yet'}
              </span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                Key ID (`keyID`)
              </label>
              <input
                type="text"
                required
                autoComplete="off"
                value={keyId}
                onChange={(e) => setKeyId(e.target.value)}
                placeholder="004a1b2c3d..."
                className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                Application Key (`applicationKey`)
              </label>
              <div className="relative mt-1">
                <input
                  type={showAppKey ? 'text' : 'password'}
                  required
                  autoComplete="off"
                  value={appKey}
                  onChange={(e) => setAppKey(e.target.value)}
                  placeholder="K004..."
                  className="cms-input w-full rounded-md px-3 py-1.5 pr-8 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowAppKey((v) => !v)}
                  aria-label={showAppKey ? 'Hide Application Key' : 'Show Application Key'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  {showAppKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                Bucket Name
              </label>
              <input
                type="text"
                required
                value={bucketName}
                onChange={(e) => setBucketName(e.target.value)}
                placeholder="chanukya-portfolio-media"
                className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                S3 Endpoint
              </label>
              <input
                type="text"
                required
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder="https://s3.us-west-004.backblazeb2.com"
                className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
              Public File Base URL
            </label>
            <input
              type="text"
              value={publicBaseUrl}
              onChange={(e) => setPublicBaseUrl(e.target.value)}
              placeholder="https://f004.backblazeb2.com/file/your-bucket-name"
              className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={savingConfig}
            className="cms-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {savingConfig
                ? 'Saving to Vault...'
                : status.is_configured
                  ? 'Update Backblaze B2 Keys in Vault'
                  : 'Save Backblaze B2 Keys to Vault'}
            </span>
          </button>
        </form>

        {/* Right: Backup Actions & Snapshot History */}
        <div className="lg:col-span-6 space-y-4">
          <div className="cms-surface-subtle rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Full CMS Snapshot Export
                </h3>
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Exports all portfolio tables, blog posts, Giscus config, AI memory &amp; legal
                  docs to <code className="font-mono">backups/*.json</code>.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={runningBackup || !status.is_configured}
                onClick={handleBackupNow}
                className="cms-btn-primary inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {runningBackup ? 'Backing up to B2...' : 'Backup CMS to Backblaze B2 Now'}
                </span>
              </button>

              <button
                type="button"
                disabled={loadingBackups || !status.is_configured}
                onClick={() => loadBackups(false)}
                className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingBackups ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh List</span>
              </button>
            </div>

            {lastBackupSummary && (
              <p className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                {lastBackupSummary}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Recent Backups in B2 ({backups.length})</span>
              </span>
            </div>

            {!status.is_configured ? (
              <div className="rounded-lg border border-dashed border-zinc-200 p-5 text-center text-xs text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                Save your Backblaze B2 credentials on the left to enable backups.
              </div>
            ) : loadingBackups ? (
              <div className="py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Listing backups in B2...
              </div>
            ) : backups.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-200 p-5 text-center text-xs text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                No snapshots in <code className="font-mono">backups/</code> yet. Click Backup CMS
                above to create one.
              </div>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {backups.map((b) => (
                  <div
                    key={b.key}
                    className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white/70 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/[0.02]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-[11px] font-medium text-zinc-900 dark:text-zinc-100">
                        {b.key.replace(/^backups\//, '')}
                      </p>
                      <p className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {formatBytes(b.size)} · {formatDate(b.lastModified)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={downloadingKey === b.key}
                      onClick={() => handleDownloadBackup(b.key)}
                      className="cms-btn-secondary inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 font-mono text-[11px] disabled:opacity-50"
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      <span>{downloadingKey === b.key ? 'Signing...' : 'Download'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
