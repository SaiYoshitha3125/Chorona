import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  CheckCircle2,
  Download,
  HardDriveDownload,
  KeyRound,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { triggerBlobDownload } from '@/export';
import {
  DisasterSnapshot,
  createFullDisasterBackupBundle,
  exportEncryptedProjectBackup,
  importEncryptedProjectBackup,
  listDisasterRecoverySnapshots,
  restoreDisasterBackupBundle,
  restoreDisasterSnapshot,
  saveDisasterRecoverySnapshot,
  useAuthVaultStore,
  useErrorMonitorStore,
} from '@/security';
import { useEditorStore } from '@/store/useEditorStore';

interface SecuritySafetyModalProps {
  open: boolean;
  onClose: () => void;
}

type SecurityTab = 'vault' | 'backup' | 'monitor';

export function SecuritySafetyModal({ open, onClose }: SecuritySafetyModalProps) {
  const project = useEditorStore((s) => s.project);
  const loadProject = useEditorStore((s) => s.loadProject);

  const authRecord = useAuthVaultStore((s) => s.authRecord);
  const isLocked = useAuthVaultStore((s) => s.isLocked);
  const configurePasscode = useAuthVaultStore((s) => s.configurePasscode);
  const disablePasscode = useAuthVaultStore((s) => s.disablePasscode);
  const lockVault = useAuthVaultStore((s) => s.lockVault);
  const saveEncryptedSecret = useAuthVaultStore((s) => s.saveEncryptedSecret);
  const loadEncryptedSecret = useAuthVaultStore((s) => s.loadEncryptedSecret);

  const logs = useErrorMonitorStore((s) => s.logs);
  const clearLogs = useErrorMonitorStore((s) => s.clearLogs);
  const exportDiagnosticsJson = useErrorMonitorStore((s) => s.exportDiagnosticsJson);

  const [tab, setTab] = useState<SecurityTab>('vault');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [secretName, setSecretName] = useState('byok_openai_key');
  const [secretValue, setSecretValue] = useState('');
  const [snapshots, setSnapshots] = useState<DisasterSnapshot[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const encInputRef = useRef<HTMLInputElement | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setSnapshots(listDisasterRecoverySnapshots());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const setNotice = (ok: string) => {
    setErrorMsg(null);
    setStatusMsg(ok);
  };
  const setErr = (err: unknown) => {
    setStatusMsg(null);
    setErrorMsg(err instanceof Error ? err.message : String(err));
  };

  const handleEnablePasscode = async () => {
    try {
      await configurePasscode(passcodeInput, 'Local Studio Vault');
      setPasscodeInput('');
      setNotice('Local passcode & AES-256-GCM key vault enabled.');
    } catch (e) {
      setErr(e);
    }
  };

  const handleDisablePasscode = async () => {
    try {
      await disablePasscode(passcodeInput);
      setPasscodeInput('');
      setNotice('Local passcode lock removed.');
    } catch (e) {
      setErr(e);
    }
  };

  const handleSaveSecret = async () => {
    try {
      await saveEncryptedSecret(secretName, secretValue);
      setSecretValue('');
      setNotice(`Encrypted "${secretName}" using AES-256-GCM.`);
    } catch (e) {
      setErr(e);
    }
  };

  const handleLoadSecret = async () => {
    try {
      const val = await loadEncryptedSecret(secretName);
      if (val === null) {
        setNotice(`No encrypted value stored for "${secretName}".`);
      } else {
        setNotice(`Decrypted "${secretName}" successfully (${val.length} chars).`);
      }
    } catch (e) {
      setErr(e);
    }
  };

  const handleExportEncryptedBackup = async () => {
    try {
      const pass = backupPassphrase.trim();
      const { blob, filename } = await exportEncryptedProjectBackup(project, pass);
      const msg = await triggerBlobDownload(blob, filename);
      setNotice(`Encrypted backup ready: ${msg}`);
    } catch (e) {
      setErr(e);
    }
  };

  const handleImportEncryptedBackup = async (file: File) => {
    try {
      const restored = await importEncryptedProjectBackup(file, backupPassphrase.trim());
      loadProject(restored);
      setNotice(`Decrypted & restored "${restored.name}" (SHA-256 verified).`);
    } catch (e) {
      setErr(e);
    }
  };

  const handleCreateSnapshot = async () => {
    try {
      await saveDisasterRecoverySnapshot(project);
      setSnapshots(listDisasterRecoverySnapshots());
      setNotice('Saved SHA-256 verified recovery snapshot.');
    } catch (e) {
      setErr(e);
    }
  };

  const handleRestoreSnapshot = async (snap: DisasterSnapshot) => {
    try {
      const restored = await restoreDisasterSnapshot(snap);
      loadProject(restored);
      setNotice(`Restored verified snapshot from ${new Date(snap.savedAt).toLocaleTimeString()}.`);
    } catch (e) {
      setErr(e);
    }
  };

  const handleFullDisasterBundle = async () => {
    try {
      const res = await createFullDisasterBackupBundle(project);
      const msg = await triggerBlobDownload(res.blob, res.filename);
      setNotice(`Full disaster backup (${res.projectCount} project(s)): ${msg}`);
    } catch (e) {
      setErr(e);
    }
  };

  const handleRestoreZipBundle = async (file: File) => {
    try {
      const restored = await restoreDisasterBackupBundle(file);
      loadProject(restored);
      setNotice(`Restored full bundle "${restored.name}".`);
    } catch (e) {
      setErr(e);
    }
  };

  const handleExportDiagnostics = async () => {
    const json = exportDiagnosticsJson();
    const blob = new Blob([json], { type: 'application/json' });
    const msg = await triggerBlobDownload(
      blob,
      `chorona-diagnostics-${new Date().toISOString().slice(0, 10)}.json`,
    );
    setNotice(msg);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-modal-title"
      data-testid="security-safety-modal"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#1E1C1A]/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col gap-3.5 overflow-y-auto rounded-t-[28px] border border-[#EADFD5] bg-[#FBF7F2] p-5 text-[#1E1C1A] shadow-2xl sm:rounded-3xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
        <div className="mx-auto h-1 w-10 rounded-full bg-[#D9CEC4] sm:hidden" />

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#6A9975]" aria-hidden="true" />
            <h2 id="security-modal-title" className="text-base font-bold">
              Security, Encryption &amp; Disaster Recovery
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close security modal"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#6E655F] hover:bg-[#EFE5DC] dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3 Organized Tabs */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#EFE5DC] p-1 text-xs dark:bg-slate-950">
          {(
            [
              { id: 'vault', label: 'Vault & Auth', icon: Lock },
              { id: 'backup', label: 'Backup & DR', icon: HardDriveDownload },
              { id: 'monitor', label: `Errors (${logs.length})`, icon: Activity },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`security-tab-${id}`}
              onClick={() => setTab(id)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 font-semibold transition ${
                tab === id
                  ? 'bg-[#1E1C1A] text-white shadow-sm dark:bg-amber-500 dark:text-slate-950'
                  : 'text-[#6E655F] hover:bg-[#FFFDF9] dark:text-slate-300'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div
            role="status"
            data-testid="security-status-msg"
            className="flex items-center gap-2 rounded-2xl border border-[#6A9975]/40 bg-[#EBF3ED] px-3 py-2 text-xs font-medium text-[#355E40]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-2xl border border-[#D66853]/40 bg-[#FCEAE3] px-3 py-2 text-xs font-medium text-[#8C3D2B]"
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* TAB 1: LOCAL AUTH & AES-256-GCM KEY VAULT */}
        {tab === 'vault' && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="rounded-2xl border border-[#EADFD5] bg-[#FFFDF9] p-3.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center justify-between">
                <span className="font-bold">Local App Passcode Lock (Zero Cloud Account)</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    authRecord?.enabled
                      ? 'bg-[#EBF3ED] text-[#4B7556]'
                      : 'bg-[#FCEAE3] text-[#B54E3B]'
                  }`}
                >
                  {authRecord?.enabled ? (isLocked ? 'Locked' : 'Unlocked') : 'Optional · Off'}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-[#6E655F]">
                Protect your studio with a local salted SHA-256 passcode. Your passcode also derives
                the AES-256-GCM encryption key (PBKDF2 100k iterations) for any stored API keys.
              </p>

              <div className="mt-2.5 flex flex-wrap gap-2">
                <input
                  type="password"
                  data-testid="vault-passcode-input"
                  placeholder={authRecord?.enabled ? 'Enter current passcode…' : 'New passcode (4+ chars)…'}
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  className="min-w-[180px] flex-1 rounded-xl border border-[#EADFD5] bg-[#FBF7F2] px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
                {!authRecord?.enabled ? (
                  <button
                    type="button"
                    data-testid="enable-passcode-btn"
                    onClick={() => void handleEnablePasscode()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E1C1A] px-3.5 py-2 font-bold text-white"
                  >
                    <Lock className="h-3.5 w-3.5" /> Enable Lock
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      data-testid="lock-now-btn"
                      onClick={lockVault}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#FCEAE3] px-3 py-2 font-bold text-[#B54E3B]"
                    >
                      <Lock className="h-3.5 w-3.5" /> Lock Now
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisablePasscode()}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#EADFD5] px-3 py-2 font-semibold"
                    >
                      <Unlock className="h-3.5 w-3.5" /> Remove Lock
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-[#EADFD5] bg-[#FFFDF9] p-3.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center gap-1.5 font-bold">
                <KeyRound className="h-4 w-4 text-[#8F74AD]" /> Encrypted API Key Vault (AES-256-GCM)
              </div>
              <p className="mt-1 text-[11px] text-[#6E655F]">
                API keys are never written to plaintext storage or project files, and are scrubbed
                automatically from logs.
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  aria-label="Secret name"
                  value={secretName}
                  onChange={(e) => setSecretName(e.target.value)}
                  className="rounded-xl border border-[#EADFD5] bg-[#FBF7F2] px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  type="password"
                  aria-label="Secret value"
                  placeholder="Paste API key or token to encrypt…"
                  value={secretValue}
                  onChange={(e) => setSecretValue(e.target.value)}
                  className="rounded-xl border border-[#EADFD5] bg-[#FBF7F2] px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveSecret()}
                  className="rounded-xl bg-[#8F74AD] px-3.5 py-1.5 font-bold text-white"
                >
                  Encrypt &amp; Store
                </button>
                <button
                  type="button"
                  onClick={() => void handleLoadSecret()}
                  className="rounded-xl border border-[#EADFD5] px-3.5 py-1.5 font-semibold"
                >
                  Verify Decrypt
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DATA BACKUP & DISASTER RECOVERY */}
        {tab === 'backup' && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="rounded-2xl border border-[#EADFD5] bg-[#FFFDF9] p-3.5 dark:border-slate-800 dark:bg-slate-950">
              <p className="font-bold">AES-256-GCM Encrypted Project Backup</p>
              <p className="mt-1 text-[11px] text-[#6E655F]">
                Exports an encrypted `.chorona.enc.json` file with a SHA-256 integrity checksum.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <input
                  type="password"
                  data-testid="backup-passphrase-input"
                  placeholder="Backup passphrase (4+ chars)…"
                  value={backupPassphrase}
                  onChange={(e) => setBackupPassphrase(e.target.value)}
                  className="min-w-[180px] flex-1 rounded-xl border border-[#EADFD5] bg-[#FBF7F2] px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
                <button
                  type="button"
                  data-testid="export-encrypted-backup-btn"
                  onClick={() => void handleExportEncryptedBackup()}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#1E1C1A] px-3 py-2 font-bold text-white"
                >
                  <Download className="h-3.5 w-3.5" /> Export Encrypted
                </button>
                <button
                  type="button"
                  onClick={() => encInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#EADFD5] px-3 py-2 font-semibold"
                >
                  <Upload className="h-3.5 w-3.5" /> Decrypt &amp; Restore
                </button>
                <input
                  ref={encInputRef}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportEncryptedBackup(f);
                    e.currentTarget.value = '';
                  }}
                />
              </div>
            </div>

            <div className="rounded-2xl border border-[#EADFD5] bg-[#FFFDF9] p-3.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold">Disaster Recovery Snapshots (SHA-256 Verified)</p>
                  <p className="text-[11px] text-[#6E655F]">
                    Rolling verified checkpoints + full `.chorona.zip` media backup.
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="create-dr-snapshot-btn"
                    onClick={() => void handleCreateSnapshot()}
                    className="rounded-xl bg-[#FCEAE3] px-3 py-1.5 font-bold text-[#B54E3B]"
                  >
                    + Snapshot
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleFullDisasterBundle()}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#EBF3ED] px-3 py-1.5 font-bold text-[#4B7556]"
                  >
                    <Archive className="h-3.5 w-3.5" /> Full .zip
                  </button>
                  <button
                    type="button"
                    onClick={() => zipInputRef.current?.click()}
                    className="rounded-xl border border-[#EADFD5] px-2.5 py-1.5 font-semibold"
                  >
                    Restore .zip
                  </button>
                  <input
                    ref={zipInputRef}
                    type="file"
                    accept=".zip"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleRestoreZipBundle(f);
                      e.currentTarget.value = '';
                    }}
                  />
                </div>
              </div>

              <div className="mt-2.5 flex max-h-32 flex-col gap-1.5 overflow-y-auto">
                {snapshots.length === 0 ? (
                  <p className="text-[11px] text-[#6E655F]">
                    No manual snapshots yet. Click <strong>+ Snapshot</strong> or edit to create one.
                  </p>
                ) : (
                  snapshots.map((snap) => (
                    <div
                      key={snap.id}
                      className="flex items-center justify-between rounded-xl bg-[#FBF7F2] px-3 py-2 dark:bg-slate-900"
                    >
                      <div>
                        <div className="font-semibold">{snap.projectName}</div>
                        <div className="font-mono text-[10px] text-[#6E655F]">
                          {new Date(snap.savedAt).toLocaleString()} · sha256:{snap.checksumSha256.slice(0, 10)}…
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRestoreSnapshot(snap)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#1E1C1A] px-2.5 py-1 text-[11px] font-bold text-white"
                      >
                        <RotateCcw className="h-3 w-3" /> Restore
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: LOCAL ERROR MONITOR (ZERO TELEMETRY) */}
        {tab === 'monitor' && (
          <div className="flex flex-col gap-2.5 text-xs">
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-[#6E655F]">
                100% local-only error ring buffer. API keys &amp; tokens are automatically redacted.
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleExportDiagnostics()}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#EADFD5] bg-[#FFFDF9] px-2.5 py-1.5 font-semibold"
                >
                  <Download className="h-3.5 w-3.5" /> Export Logs
                </button>
                <button
                  type="button"
                  onClick={clearLogs}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#FCEAE3] px-2.5 py-1.5 font-semibold text-[#B54E3B]"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </button>
              </div>
            </div>

            <div className="flex max-h-52 flex-col gap-1.5 overflow-y-auto rounded-2xl border border-[#EADFD5] bg-[#FFFDF9] p-2.5 dark:border-slate-800 dark:bg-slate-950">
              {logs.length === 0 ? (
                <p className="py-6 text-center text-[#6E655F]">
                  No errors recorded — everything is running smoothly.
                </p>
              ) : (
                logs.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl bg-[#FBF7F2] p-2 font-mono text-[10px] dark:bg-slate-900"
                  >
                    <div className="flex justify-between font-bold text-[#D66853]">
                      <span>
                        [{entry.severity.toUpperCase()}] {entry.source}
                      </span>
                      <span className="text-[#6E655F]">
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="mt-0.5 break-all text-[#1E1C1A] dark:text-slate-200">
                      {entry.message}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
