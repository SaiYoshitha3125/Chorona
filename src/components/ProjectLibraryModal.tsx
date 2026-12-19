import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Cloud,
  Copy,
  Folder,
  FolderPlus,
  Pencil,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { createDefaultProject, createId } from '@/model';
import {
  CloudSyncProvider,
  ProjectFolderRecord,
  StoredProjectRecord,
  createLibraryFolder,
  deleteLibraryFolder,
  deleteLibraryProject,
  duplicateLibraryProject,
  exportProjectBundleZip,
  importProjectBundleZip,
  listLibraryFolders,
  listLibraryProjects,
  loadLibraryProject,
  loadMediaBinary,
  moveLibraryProjectToFolder,
  renameLibraryProject,
  saveProjectToLibrary,
  uploadBundleToUserCloud,
} from '@/storage';
import { mediaRegistry } from '@/media';
import { triggerBlobDownload } from '@/export';
import { useEditorStore } from '@/store/useEditorStore';

interface ProjectLibraryModalProps {
  open: boolean;
  onClose: () => void;
}

export function ProjectLibraryModal({ open, onClose }: ProjectLibraryModalProps) {
  const project = useEditorStore((s) => s.project);
  const loadProject = useEditorStore((s) => s.loadProject);

  const [projects, setProjects] = useState<StoredProjectRecord[]>([]);
  const [folders, setFolders] = useState<ProjectFolderRecord[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>('__all__');
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Optional user-owned cloud sync (disabled until user supplies token)
  const [showCloudSync, setShowCloudSync] = useState(false);
  const [cloudProvider, setCloudProvider] = useState<CloudSyncProvider>('google-drive');
  const [cloudToken, setCloudToken] = useState('');

  const zipInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = async () => {
    const [prjs, flds] = await Promise.all([listLibraryProjects(), listLibraryFolders()]);
    setProjects(prjs);
    setFolders(flds);
  };

  useEffect(() => {
    if (!open) return;
    void refresh();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const visibleProjects =
    activeFolder === '__all__'
      ? projects
      : projects.filter((p) => (p.folder ?? '') === activeFolder);

  const handleSaveCurrent = async () => {
    setBusy(true);
    try {
      const folderArg = activeFolder === '__all__' ? undefined : activeFolder;
      await saveProjectToLibrary(project, folderArg);
      await refresh();
      setStatusMessage(`Saved "${project.name}" to local library.`);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateNew = async () => {
    const fresh = createDefaultProject();
    fresh.id = createId('prj');
    fresh.name = `Untitled Project ${projects.length + 1}`;
    await saveProjectToLibrary(fresh, activeFolder === '__all__' ? undefined : activeFolder);
    loadProject(fresh);
    await refresh();
    setStatusMessage(`Created "${fresh.name}".`);
  };

  const handleOpenProject = async (id: string) => {
    const loaded = await loadLibraryProject(id);
    if (!loaded) return;
    // Rehydrate stored media blobs into mediaRegistry
    for (const asset of Object.values(loaded.mediaAssets)) {
      const blob = await loadMediaBinary(asset.sourceRef);
      if (blob) {
        await mediaRegistry.registerBlob(asset, blob);
      }
    }
    loadProject(loaded);
    setStatusMessage(`Loaded "${loaded.name}".`);
    onClose();
  };

  const handleDuplicate = async (id: string) => {
    await duplicateLibraryProject(id);
    await refresh();
    setStatusMessage('Duplicated project.');
  };

  const handleConfirmRename = async (id: string) => {
    if (renameValue.trim()) {
      await renameLibraryProject(id, renameValue);
      await refresh();
      setStatusMessage('Renamed project.');
    }
    setRenamingId(null);
  };

  const handleDelete = async (id: string) => {
    await deleteLibraryProject(id);
    await refresh();
    setStatusMessage('Deleted project from library.');
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    await createLibraryFolder(newFolderName);
    setNewFolderName('');
    await refresh();
    setStatusMessage('Created folder.');
  };

  const handleExportZip = async () => {
    setBusy(true);
    try {
      const bundle = await exportProjectBundleZip(project);
      triggerBlobDownload(bundle.blob, bundle.filename);
      setStatusMessage(
        `Exported "${bundle.filename}" (${bundle.mediaCount} bundled media asset(s)).`,
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'ZIP export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportZip = async (file: File) => {
    setBusy(true);
    try {
      const { project: restored, restoredMediaIds } = await importProjectBundleZip(file);
      for (const assetId of restoredMediaIds) {
        const asset = restored.mediaAssets[assetId];
        if (!asset) continue;
        const blob = await loadMediaBinary(asset.sourceRef);
        if (blob) await mediaRegistry.registerBlob(asset, blob);
      }
      await saveProjectToLibrary(restored);
      loadProject(restored);
      await refresh();
      setStatusMessage(
        `Imported "${restored.name}" with ${restoredMediaIds.length} media file(s).`,
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'ZIP import failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloudUpload = async () => {
    if (!cloudToken.trim()) {
      setStatusMessage('Paste your own OAuth access token first (zero vendor servers).');
      return;
    }
    setBusy(true);
    try {
      const bundle = await exportProjectBundleZip(project);
      const uploaded = await uploadBundleToUserCloud(bundle.blob, bundle.filename, {
        provider: cloudProvider,
        accessToken: cloudToken,
      });
      setStatusMessage(`Synced "${uploaded.name}" directly to your ${cloudProvider}.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="library-modal-title"
      data-testid="project-library-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col gap-3 overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Folder className="h-5 w-5 text-amber-500" aria-hidden="true" />
            <h2 id="library-modal-title" className="text-base font-bold">
              Local Project Library &amp; Portable Bundles
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close project library"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 text-xs dark:border-slate-800">
          <button
            type="button"
            data-testid="save-project-library-btn"
            disabled={busy}
            onClick={() => void handleSaveCurrent()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-amber-400"
          >
            <Save className="h-3.5 w-3.5" /> Save Current
          </button>
          <button
            type="button"
            data-testid="new-project-library-btn"
            onClick={() => void handleCreateNew()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" /> New Project
          </button>
          <button
            type="button"
            data-testid="export-zip-bundle-btn"
            disabled={busy}
            onClick={() => void handleExportZip()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-semibold text-cyan-700 hover:bg-cyan-500/20 dark:text-cyan-300"
          >
            <Archive className="h-3.5 w-3.5" /> Export .zip Bundle
          </button>
          <button
            type="button"
            data-testid="import-zip-bundle-btn"
            disabled={busy}
            onClick={() => zipInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" /> Import .zip
          </button>
          <input
            ref={zipInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportZip(file);
              e.currentTarget.value = '';
            }}
          />
          <button
            type="button"
            data-testid="toggle-cloud-sync-btn"
            onClick={() => setShowCloudSync((v) => !v)}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Cloud className="h-3.5 w-3.5 text-emerald-500" /> Own Cloud Sync
          </button>
        </div>

        {statusMessage && (
          <div
            role="status"
            aria-live="polite"
            data-testid="library-status-msg"
            className="rounded-lg bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-200"
          >
            {statusMessage}
          </div>
        )}

        {/* Optional User-Owned Cloud Sync */}
        {showCloudSync && (
          <div className="flex flex-col gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
            <p className="font-semibold text-emerald-700 dark:text-emerald-300">
              Optional Sync to Your Own Google Drive or Dropbox (No Vendor Storage)
            </p>
            <p className="text-[11px] text-slate-500">
              Chorona never hosts your projects or tokens. Supply a short-lived OAuth access token
              from your own Google Drive or Dropbox account to upload/download `.chorona.zip`
              backups directly from this browser.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Cloud provider"
                value={cloudProvider}
                onChange={(e) => setCloudProvider(e.target.value as CloudSyncProvider)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="google-drive">Google Drive (User Owned)</option>
                <option value="dropbox">Dropbox (User Owned)</option>
              </select>
              <input
                type="password"
                aria-label="OAuth access token"
                placeholder="Paste your personal OAuth access token…"
                value={cloudToken}
                onChange={(e) => setCloudToken(e.target.value)}
                className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCloudUpload()}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                Upload Bundle
              </button>
            </div>
          </div>
        )}

        {/* Main 2-column Library View */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden sm:grid-cols-[200px_1fr]">
          {/* Folders Sidebar */}
          <div className="flex flex-col gap-2 overflow-y-auto rounded-xl border border-slate-200 p-2.5 text-xs dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveFolder('__all__')}
              className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-left font-medium ${
                activeFolder === '__all__'
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span>All Projects</span>
              <span className="font-mono text-[10px]">{projects.length}</span>
            </button>

            {folders.map((fld) => (
              <div key={fld.id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setActiveFolder(fld.name)}
                  className={`flex flex-1 items-center justify-between rounded-lg px-2 py-1.5 text-left font-medium ${
                    activeFolder === fld.name
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="truncate">{fld.name}</span>
                  <span className="font-mono text-[10px]">
                    {projects.filter((p) => p.folder === fld.name).length}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete folder ${fld.name}`}
                  onClick={() => void deleteLibraryFolder(fld.id).then(refresh)}
                  className="rounded p-1 text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}

            <div className="mt-auto flex gap-1 pt-2">
              <input
                type="text"
                data-testid="new-folder-input"
                aria-label="New folder name"
                placeholder="New folder…"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCreateFolder();
                }}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                data-testid="create-folder-btn"
                aria-label="Create folder"
                onClick={() => void handleCreateFolder()}
                className="rounded-lg bg-slate-200 p-1.5 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Projects List */}
          <div className="flex flex-col gap-2 overflow-y-auto pr-1 text-xs">
            {visibleProjects.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500 dark:border-slate-700">
                No saved projects in this folder yet. Click <strong>Save Current</strong> to store
                your active timeline locally.
              </div>
            ) : (
              visibleProjects.map((rec) => (
                <div
                  key={rec.id}
                  data-testid={`library-project-${rec.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="min-w-0 flex-1">
                    {renamingId === rec.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleConfirmRename(rec.id);
                          }}
                          className="rounded border border-amber-500 bg-white px-2 py-0.5 text-xs dark:bg-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => void handleConfirmRename(rec.id)}
                          className="rounded bg-amber-500 px-2 py-0.5 font-semibold text-slate-950"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleOpenProject(rec.id)}
                        className="truncate text-left text-sm font-semibold hover:text-amber-500"
                      >
                        {rec.name}
                      </button>
                    )}
                    <div className="text-[10px] text-slate-500">
                      Updated {new Date(rec.updatedAt).toLocaleString()}
                      {rec.folder ? ` • Folder: ${rec.folder}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {folders.length > 0 && (
                      <select
                        aria-label={`Folder for ${rec.name}`}
                        value={rec.folder ?? ''}
                        onChange={(e) =>
                          void moveLibraryProjectToFolder(rec.id, e.target.value || undefined).then(
                            refresh,
                          )
                        }
                        className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px] dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="">No folder</option>
                        {folders.map((f) => (
                          <option key={f.id} value={f.name}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      title="Rename"
                      aria-label={`Rename ${rec.name}`}
                      onClick={() => {
                        setRenamingId(rec.id);
                        setRenameValue(rec.name);
                      }}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Duplicate"
                      aria-label={`Duplicate ${rec.name}`}
                      onClick={() => void handleDuplicate(rec.id)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete"
                      aria-label={`Delete ${rec.name}`}
                      onClick={() => void handleDelete(rec.id)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
