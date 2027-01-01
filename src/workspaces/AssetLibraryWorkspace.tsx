import { isOnTheWeb } from '../utils/projectSites.ts';
import { visible } from '../utils/showable.ts';
import { fileDownload } from '../utils/imageLink';
import { loadedProjectLabel } from '../utils/projectName.ts';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { backend } from '../backend/client.ts';
import { MediaArchiveOrigin, MediaItem, RecentProject, ReferenceItem, ShotPrompt } from '../types';
import { loadProjectFromFolder } from '../services/projectService';
import {
  BUILTIN_ASSET_PACKS,
  buildAssetPackManifest,
  getAssetPackTypeCounts,
  loadImportedAssetPacks,
  normalizeAssetPackManifest,
  saveImportedAssetPacks,
  upsertImportedAssetPack,
  type AssetPack,
  type AssetPackItem,
  type AssetPackItemType,
} from '../data/assetPacks';
import {
  buildUnsplashMediaItem,
  hasUnsplashAccessKey,
  searchUnsplashPhotos,
  trackUnsplashDownload,
  type UnsplashOrientation,
  type UnsplashStockAsset,
} from '../services/unsplashService';
import { archiveOriginLabel, libraryPlacement, shotMediaUrls } from '../utils/shotEditing';
import { autoTags, moveToFolder, saveFolder, tagsFull, uniqueTags, withoutTag, withTag, type AutoTag, type LibraryFolder } from '../utils/libraryItems';
import { FolderSelect, FolderSidebar, RestoreActions, TagEditor } from '../components/library/LibraryItemTools';
import { LocalLibraryPanel } from '../components/LocalLibraryPanel';
import { saveVideoFrameAsMedia, type FrameSource } from '../services/videoFrameStill';
import { FRAME_LOADING_MESSAGE, frameErrorNotice, frameSaveBlocker, noticeText, projectChangedFrameNotice, savedFrameNotice } from '../utils/videoFrameStill';
import { BoxIcon, ImageIcon, VideoIcon, MusicNoteIcon, TagIcon, SearchIcon, DownloadIcon, UploadIcon, XIcon, GridIcon, ListIcon, FolderIcon } from '../components/icons';
import { isWindowOpen } from '../components/useDialogKeys';
import MediaImage, { isExrMedia } from '../components/MediaImage';

/**
 * Library — browse everything the studio has made or collected. Modelled on
 * Apple Photos / Magnific: a quiet sidebar of collections, a dense adaptive
 * grid with hover actions, an inspector for the selected asset, and quick
 * look on double-click or space.
 */

type LibraryAssetKind = 'image' | 'video' | 'audio' | 'reference';

const ASSET_PACK_TYPE_LABELS: Record<AssetPackItemType, string> = {
  hdri: 'HDRI',
  model: 'Model',
  material: 'Material',
  'render-preset': 'Render preset',
  'stock-preset': 'Stock preset',
};

type LibraryAsset = {
  id: string;
  name: string;
  kind: LibraryAssetKind;
  url?: string | null;
  category?: 'shot';
  projectName: string;
  projectPath?: string | null;
  origin: 'current' | 'recent';
  source?: string;
  detail?: string;
  generatedBy?: string;
  createdAt?: string;
  /** Project media only: what "Save frame" needs (the id, the original file behind a proxy, the length). */
  media?: { id: string; originalUrl?: string; duration?: number };
  /** Frame or take that left its shot (#43), and whether it shows only in Archived. */
  archived?: MediaArchiveOrigin;
  archivedOnly?: boolean;
  /** The user's tags and the ones the app knows (#50). */
  tags?: string[];
  auto: AutoTag[];
  folderId?: string;
};

/** On the internet, in a project that is not open: nobody was asked about its sites (#269). */
const isOfAnotherSite = ({ origin, url }: Pick<LibraryAsset, 'origin' | 'url'>) => origin === 'recent' && Boolean(url) && isOnTheWeb(url!);

type QuickLook = { url: string; name: string; kind: LibraryAssetKind; frame?: FrameSource; projectPath?: string | null; add?: (item: MediaItem) => void };

interface AssetLibraryWorkspaceProps {
  currentProjectName?: string | null;
  currentProjectPath?: string | null;
  mediaItems: MediaItem[];
  references: ReferenceItem[];
  shotPrompts: ShotPrompt[];
  recentProjects: RecentProject[];
  onAddStockImage?: (item: MediaItem) => void;
  /** Adds a generated image to the current project (the same path as every generated image). */
  onAddGeneratedMedia?: (item: MediaItem) => void;
  /** Imports files into the project media (same path as the Edit media bin). */
  onImportFiles?: (files: File[]) => void | Promise<void>;
  /** At the end of its track, on the Edit page. False when no track takes it. */
  onAddToTimeline?: (mediaId: string) => boolean;
  /** A file of another project, copied into this one. False when it was left out. */
  onAddFromProject?: (asset: { id: string; name: string; kind: LibraryAssetKind; url?: string | null; duration?: number; projectName: string; projectPath?: string | null; origin: 'current' | 'recent'; source?: string; generatedBy?: string }) => Promise<boolean>;
  /** Tags and folders of the current project's media; not an undo step. */
  onUpdateMedia?: (update: (items: MediaItem[]) => MediaItem[]) => void;
  /** Puts an item in a shot or in a new one; returns what to tell the user. */
  folders?: LibraryFolder[];
  onChangeFolders?: (folders: LibraryFolder[]) => void;
  onRestoreToShot?: (itemId: string, target: number | 'new') => string;
}

type Collection = `folder:${string}` | 'archived' | 'all' | 'image' | 'video' | 'audio' | 'reference' | 'shots' | 'generated' | 'stock' | 'packs' | 'local';
type Density = 'small' | 'medium' | 'large';
type Sort = 'recent' | 'name' | 'project';

const toAssetIdSegment = (value: string) =>
  value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'project';

const buildAssetIdPrefix = (origin: LibraryAsset['origin'], projectName: string, projectPath: string | null) =>
  `${origin}-${toAssetIdSegment(projectPath || projectName)}`;

const placeOf = (shot?: ShotPrompt) => (shot ? { sceneNumber: shot.sceneNumber, shotLabel: shot.shotLabel || String(shot.shot) } : {});

const mapMediaAssets = (items: MediaItem[], shots: ShotPrompt[], projectName: string, projectPath: string | null, origin: LibraryAsset['origin']): LibraryAsset[] => {
  const idPrefix = buildAssetIdPrefix(origin, projectName, projectPath);
  const usedByShots = shotMediaUrls(shots);
  const shotByNumber = new Map(shots.map((shot) => [shot.shot, shot]));
  return items.map((item, index) => ({ item, index, placement: libraryPlacement(item, usedByShots) })).filter(({ placement }) => placement !== 'hidden').map(({ item, index, placement }) => ({
    id: `${idPrefix}-media-${item.id || index}`,
    name: item.name || `media_${index + 1}`,
    kind: item.type,
    url: item.url,
    projectName,
    projectPath,
    origin,
    source: item.source,
    generatedBy: item.generatedBy,
    media: { id: item.id, originalUrl: item.sourceUrl, duration: item.duration },
    tags: item.tags,
    folderId: origin === 'current' ? item.folderId : undefined,
    auto: autoTags(placement === 'normal' ? placeOf(shotByNumber.get(item.fromShot ?? -1)) : { archived: item.archived }),
    ...(placement === 'normal' ? {} : { archived: item.archived, archivedOnly: placement === 'archived' }),
  }));
};

const mapReferenceAssets = (references: ReferenceItem[], projectName: string, projectPath: string | null, origin: LibraryAsset['origin']): LibraryAsset[] => {
  const idPrefix = buildAssetIdPrefix(origin, projectName, projectPath);
  return references.map((ref, index) => ({
    id: `${idPrefix}-ref-${ref.id || index}`,
    name: ref.name || `reference_${index + 1}`,
    kind: 'reference',
    url: ref.imageUrl,
    projectName,
    projectPath,
    origin,
    detail: ref.type,
    auto: [],
    generatedBy: ref.generatedBy,
  }));
};

const mapShotAssets = (shots: ShotPrompt[], projectName: string, projectPath: string | null, origin: LibraryAsset['origin']): LibraryAsset[] => {
  const assets: LibraryAsset[] = [];
  const idPrefix = buildAssetIdPrefix(origin, projectName, projectPath);
  shots.forEach((shot, index) => {
    const shotLabel = shot.shot || index + 1;
    const baseId = `${idPrefix}-shot-${shotLabel}-${index}`;
    const description = shot.description ? ` · ${shot.description.slice(0, 32)}` : '';
    const push = (suffix: string, name: string, kind: LibraryAssetKind, url: string | undefined, detail: string) => {
      if (!url) return;
      assets.push({ id: `${baseId}-${suffix}`, name: `Shot ${shotLabel} ${name}${description}`, kind, url, projectName, projectPath, origin, category: 'shot', detail, generatedBy: shot.generatedBy, auto: autoTags(placeOf(shot)) });
    };
    push('storyboard', 'Storyboard', 'image', shot.imageUrl, 'storyboard');
    push('sketch', 'Sketch', 'image', shot.sketchUrl, 'sketch');
    push('start-frame', 'Start frame', 'image', shot.startFrameUrl, 'start frame');
    push('end-frame', 'End frame', 'image', shot.endFrameUrl, 'end frame');
    push('motion-ref', 'Motion ref', 'video', shot.motionReferenceUrl, 'motion ref');
    push('video', 'Video', 'video', shot.videoUrl, 'storyboard video');
  });
  return assets;
};

const isLikelyImageUrl = (url: string) => {
  if (!url) return false;
  if (url.startsWith('data:image') || url.startsWith('blob:')) return true;
  return /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(url.split('?')[0]) || !/\.[a-z0-9]{2,5}(?:$|[?#])/i.test(url);
};

/** A link may only point at media, never run something (URLs can come from agents and imported projects). */

const isArchiveAsset = (asset: Pick<LibraryAsset, 'url' | 'name' | 'generatedBy'>) =>
  Boolean(asset.url && /\.(zip|exr|glb|gltf|fbx|obj)(?:$|[?#])/i.test(asset.url)) ||
  Boolean(asset.name && /\.(zip|glb|gltf|fbx|obj)$/i.test(asset.name)) ||
  /EXR|ACES HDR/i.test(asset.generatedBy || '');

const formatBytes = (value?: number) => {
  if (!value) return null;
  if (value < 1_000_000) return `${Math.round(value / 1_000)} KB`;
  return `${(value / 1_000_000).toFixed(1)} MB`;
};

const formatPackCounts = (pack: AssetPack) =>
  Object.entries(getAssetPackTypeCounts(pack)).map(([type, count]) => `${count} ${ASSET_PACK_TYPE_LABELS[type as AssetPackItemType] || type}`).join(' · ');

const AssetLibraryWorkspace: React.FC<AssetLibraryWorkspaceProps> = ({
  currentProjectName,
  currentProjectPath,
  mediaItems,
  references,
  shotPrompts,
  recentProjects,
  onAddStockImage,
  onAddGeneratedMedia,
  onImportFiles,
  onAddToTimeline,
  onAddFromProject,
  onUpdateMedia,
  onRestoreToShot,
  folders = [],
  onChangeFolders,
}) => {
  const [remoteAssets, setRemoteAssets] = useState<LibraryAsset[]>([]);
  const [search, setSearch] = useState('');
  const [collection, setCollection] = useState<Collection>('all');
  const [density, setDensity] = useState<Density>('medium');
  const [sort, setSort] = useState<Sort>('recent');
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Several at once: Ctrl/⌘ + click toggles, Shift + click takes a range (#50). */
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [quickLook, setQuickLook] = useState<QuickLook | null>(null);
  /** The size in pixels of what Quick Look shows; of another file, it is not known yet. */
  const [measured, setQuickLookSize] = useState<{ url?: string | null; width: number; height: number } | null>(null);
  const quickLookSize = measured && measured.width > 0 && measured.url === quickLook?.url ? measured : null;
  const quickLookVideoRef = useRef<HTMLVideoElement | null>(null);
  // An object, so the same text twice restarts the timer.
  const [notice, setNoticeState] = useState<{ text: string } | null>(null);
  const setNotice = (text: string | null) => setNoticeState(text === null ? null : { text });
  const addTag = (items: MediaItem[], tag: string) => {
    const ids = new Set(items.map((item) => item.id));
    const full = tagsFull(items, ids, tag);
    if (full) setNotice(items.length === 1 ? 'This item already has 20 tags; remove one first.' : `${full} of them already ${full === 1 ? 'has' : 'have'} 20 tags and did not get “${tag}”.`);
    onUpdateMedia?.((current) => withTag(current, ids, tag));
  };
  const [savingFrame, setSavingFrame] = useState(false);
  const savingFrameRef = useRef(false);
  // Read after the capture: a project opened meanwhile must not receive the frame.
  const frameTargetRef = useRef({ add: onAddGeneratedMedia, projectPath: currentProjectPath });
  frameTargetRef.current = { add: onAddGeneratedMedia, projectPath: currentProjectPath };

  /** Quick look of an asset; a video of the current project can save frames. */
  const openQuickLook = (asset: Pick<LibraryAsset, 'url' | 'name' | 'kind' | 'origin' | 'media' | 'id' | 'generatedBy'> | null) => {
    if (!asset?.url) { setQuickLook(null); return; }
    if (isOfAnotherSite(asset)) { setNotice('This file is on the internet. Open its project to see it.'); return; }
    const canSaveFrame = asset.kind === 'video' && asset.origin === 'current' && !isArchiveAsset(asset);
    setQuickLook({
      url: asset.url,
      name: asset.name,
      kind: asset.kind,
      // The session it was opened in (App makes a new writer per project session, even for the same folder).
      projectPath: currentProjectPath,
      add: onAddGeneratedMedia,
      frame: canSaveFrame ? { id: asset.media?.id || asset.id, name: asset.name, url: asset.url, originalUrl: asset.media?.originalUrl, duration: asset.media?.duration } : undefined,
    });
  };

  // Another project opened: a quick look of the old project's video must not save into the new one.
  useEffect(() => { setQuickLook(null); setSelectedId(null); draggedRef.current = []; setPicked(new Set()); setTagFilter([]); setCollection((prev) => (prev.startsWith('folder:') ? 'all' : prev)); }, [currentProjectPath, onAddGeneratedMedia]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNoticeState(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const saveQuickLookFrame = async () => {
    const frame = quickLook?.frame;
    const target = frameTargetRef.current;
    if (!frame || !target.add || savingFrameRef.current) return;
    const video = quickLookVideoRef.current;
    const blocker = frameSaveBlocker({ projectPath: quickLook?.projectPath, add: quickLook?.add }, target, video?.readyState);
    if (blocker === 'project-changed') { setQuickLook(null); setNotice(projectChangedFrameNotice(false)); return; }
    if (video?.error) { setNotice(`Could not save the frame: this video cannot be played here (${noticeText(video.error.message || `media error ${video.error.code}`)}).`); return; }
    if (blocker || !video) { setNotice(FRAME_LOADING_MESSAGE); return; }
    savingFrameRef.current = true;
    setSavingFrame(true);
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : frame.duration && frame.duration > 0 ? frame.duration : undefined;
    try {
      const saved = await saveVideoFrameAsMedia({
        source: { ...frame, duration },
        time: video.currentTime,
        video,
        projectPath: target.projectPath,
      });
      if (frameTargetRef.current.add !== target.add || frameTargetRef.current.projectPath !== target.projectPath) {
        setNotice(projectChangedFrameNotice(saved.savedToDisk, target.projectPath));
        return;
      }
      target.add!(saved.item);
      setNotice(savedFrameNotice({ name: saved.item.name, ...saved }));
    } catch (error) {
      setNotice(frameErrorNotice(error));
    } finally {
      savingFrameRef.current = false;
      setSavingFrame(false);
    }
  };
  const saveQuickLookFrameRef = useRef(saveQuickLookFrame);
  saveQuickLookFrameRef.current = saveQuickLookFrame;
  const [stockQuery, setStockQuery] = useState('cinematic production design');
  const [stockOrientation, setStockOrientation] = useState<UnsplashOrientation>('landscape');
  const [stockResults, setStockResults] = useState<UnsplashStockAsset[]>([]);
  const [stockStatus, setStockStatus] = useState<string | null>(null);
  const [isStockLoading, setIsStockLoading] = useState(false);
  const [unsplashReady, setUnsplashReady] = useState(() => hasUnsplashAccessKey());
  const [importedPacks, setImportedPacks] = useState<AssetPack[]>(() => loadImportedAssetPacks());
  const [packStatus, setPackStatus] = useState<string | null>(null);
  const [selectedPackId, setSelectedPackId] = useState(BUILTIN_ASSET_PACKS[0]?.id || '');
  const packImportInputRef = useRef<HTMLInputElement | null>(null);
  const mediaImportInputRef = useRef<HTMLInputElement | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const importFiles = async (list: FileList | null) => {
    // A copy: the list of an input is emptied with it, and the import reads one file after another (#157).
    const files = Array.from(list ?? []);
    if (!onImportFiles || files.length === 0) return;
    setIsImporting(true);
    try {
      await onImportFiles(files);
    } finally {
      setIsImporting(false);
    }
  };
  const addFromProject = async (asset: LibraryAsset) => {
    if (!onAddFromProject) return;
    setIsImporting(true);
    try {
      if (await onAddFromProject({ ...asset, duration: asset.media?.duration })) setNotice(`"${asset.name}" is now in this project.`);
    } finally {
      setIsImporting(false);
    }
  };
  const gridRef = useRef<HTMLDivElement | null>(null);

  const currentAssets = useMemo(() => {
    const projectLabel = currentProjectName || 'Current project';
    return [
      ...mapMediaAssets(mediaItems, shotPrompts, projectLabel, currentProjectPath || null, 'current'),
      ...mapReferenceAssets(references, projectLabel, currentProjectPath || null, 'current'),
      ...mapShotAssets(shotPrompts, projectLabel, currentProjectPath || null, 'current'),
    ];
  }, [currentProjectName, currentProjectPath, mediaItems, references, shotPrompts]);

  useEffect(() => {
    let isActive = true;
    const loadAssets = async () => {
      if (recentProjects.length === 0) {
        setRemoteAssets([]);
        setLoadError(null);
        return;
      }
      if (!backend().project) {
        setLoadError('Assets from other projects need the local server (npm start).');
        setRemoteAssets([]);
        return;
      }
      setIsLoading(true);
      setLoadError(null);
      const candidates = recentProjects.filter((project) => project.path && project.path !== currentProjectPath);
      const results = await Promise.allSettled(candidates.map(async (project) => {
        const loaded = await loadProjectFromFolder(project.path);
        const projectName = loadedProjectLabel(loaded, project.name, project.path);
        return [
          ...mapMediaAssets(loaded.mediaItems || [], loaded.projectHub?.shotPrompts || [], projectName, project.path, 'recent'),
          ...mapReferenceAssets(loaded.references || [], projectName, project.path, 'recent'),
          ...mapShotAssets(loaded.projectHub?.shotPrompts || [], projectName, project.path, 'recent'),
        ];
      }));
      if (!isActive) return;
      const next: LibraryAsset[] = [];
      results.forEach((result) => { if (result.status === 'fulfilled') next.push(...result.value); });
      if (results.some((r) => r.status === 'rejected') && next.length === 0) setLoadError('Could not load assets from recent projects.');
      setRemoteAssets(next);
      setIsLoading(false);
    };
    loadAssets().catch((error) => {
      if (!isActive) return;
      setLoadError(error instanceof Error ? error.message : 'Failed to load assets.');
      setIsLoading(false);
    });
    return () => { isActive = false; };
  }, [recentProjects, currentProjectPath]);

  useEffect(() => {
    const update = () => setUnsplashReady(hasUnsplashAccessKey());
    window.addEventListener('storage', update);
    window.addEventListener('focus', update);
    return () => {
      window.removeEventListener('storage', update);
      window.removeEventListener('focus', update);
    };
  }, []);

  const allAssets = useMemo(() => [...currentAssets, ...remoteAssets], [currentAssets, remoteAssets]);

  const counts = useMemo(() => allAssets.reduce((acc, asset) => {
    if (asset.archived) acc.archived += 1;
    if (asset.archivedOnly) return acc;
    acc.all += 1;
    acc[asset.kind] += 1;
    if (asset.category === 'shot') acc.shots += 1;
    if (asset.source === 'generated' || asset.generatedBy) acc.generated += 1;
    return acc;
  }, { all: 0, image: 0, video: 0, audio: 0, reference: 0, shots: 0, generated: 0, archived: 0 }), [allAssets]);

  const inCollection = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allAssets.filter((asset) => {
      if (collection.startsWith('folder:')) { if (asset.folderId !== collection.slice(7)) return false; }
      else if (collection === 'archived') { if (!asset.archived) return false; }
      else if (asset.archivedOnly) return false;
      else if (collection === 'shots') { if (asset.category !== 'shot') return false; }
      else if (collection === 'generated') { if (!(asset.source === 'generated' || asset.generatedBy)) return false; }
      else if (collection !== 'all' && collection !== 'stock' && collection !== 'packs' && collection !== 'local' && asset.kind !== collection) return false;
      if (!term) return true;
      return asset.name.toLowerCase().includes(term) || asset.projectName.toLowerCase().includes(term) || (asset.detail || '').toLowerCase().includes(term) || (asset.generatedBy || '').toLowerCase().includes(term) || (asset.archived ? `${archiveOriginLabel(asset.archived)} ${asset.archived.scene || ''}`.toLowerCase().includes(term) : false) || (asset.tags || []).some((tag) => tag.toLowerCase().includes(term));
    });
  }, [allAssets, collection, search]);
  const tagNames = (asset: LibraryAsset) => [...(asset.tags || []), ...asset.auto.map((tag) => tag.name)];
  const knownTags = useMemo(() => uniqueTags(mediaItems.flatMap((item) => item.tags || [])).sort((a, b) => a.localeCompare(b)), [mediaItems]);
  /** The tags to filter by, from what the collection shows now; every chosen tag must be there. */
  const tagGroups = useMemo(() => {
    const groups = new Map<string, Map<string, number>>([['Your tags', new Map()], ['Status', new Map()], ['Scenes', new Map()], ['Shots', new Map()]]);
    const spelling = new Map(knownTags.map((tag) => [tag.toLowerCase(), tag]));
    for (const asset of inCollection) {
      for (const own of asset.tags || []) { const tag = spelling.get(own.toLowerCase()) || own; groups.get('Your tags')!.set(tag, (groups.get('Your tags')!.get(tag) || 0) + 1); }
      for (const tag of asset.auto) groups.get(tag.group)!.set(tag.name, (groups.get(tag.group)!.get(tag.name) || 0) + 1);
    }
    return [...groups].map(([name, tags]) => ({ name, tags: [...tags].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })) })).filter((group) => group.tags.length);
  }, [inCollection, knownTags]);

  const filteredAssets = useMemo(() => {
    const list = tagFilter.length ? inCollection.filter((asset) => { const names = new Set(tagNames(asset).map((name) => name.toLowerCase())); return tagFilter.every((tag) => names.has(tag.toLowerCase())); }) : [...inCollection];
    if (sort === 'name') return list.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'project') return list.sort((a, b) => a.projectName.localeCompare(b.projectName) || a.name.localeCompare(b.name));
    return list;
  }, [inCollection, tagFilter, sort]);

  const pickedAssets = useMemo(() => filteredAssets.filter((asset) => picked.has(asset.id)), [filteredAssets, picked]);
  /** The panel edits what is highlighted: of a selection, the one still on screen (#50). */
  const selected = useMemo(() => (pickedAssets.length === 1 ? pickedAssets[0] : filteredAssets.find((asset) => asset.id === selectedId) || allAssets.find((asset) => asset.id === selectedId) || null), [allAssets, filteredAssets, selectedId, pickedAssets]);
  const pickAsset = (asset: LibraryAsset, event: React.MouseEvent) => {
    const toggle = event.ctrlKey || event.metaKey;
    if (event.shiftKey && selectedId) {
      const from = filteredAssets.findIndex((entry) => entry.id === selectedId);
      const to = filteredAssets.findIndex((entry) => entry.id === asset.id);
      if (from >= 0 && to >= 0) {
        setPicked(new Set([...(toggle ? picked : []), ...filteredAssets.slice(Math.min(from, to), Math.max(from, to) + 1).map((entry) => entry.id)]));
        return;
      }
    }
    if (toggle) {
      const next = new Set(picked.size ? picked : selectedId ? [selectedId] : []);
      if (next.has(asset.id)) next.delete(asset.id); else next.add(asset.id);
      setPicked(next);
      if (!next.has(asset.id)) { setSelectedId([...next].at(-1) ?? null); return; }
    } else setPicked(new Set());
    setSelectedId(asset.id);
  };
  /** The files of this project among the given assets: only they keep tags. */
  const mediaIdsOf = (assets: LibraryAsset[]) => new Set(assets.flatMap((asset) => (asset.origin === 'current' && asset.media ? [asset.media.id] : [])));
  const folderCounts = useMemo(() => { const counted = new Map<string, number>(); for (const asset of currentAssets) if (asset.folderId) counted.set(asset.folderId, (counted.get(asset.folderId) || 0) + 1); return counted; }, [currentAssets]);
  const draggedRef = useRef<LibraryAsset[]>([]);
  const moveAssets = (assets: LibraryAsset[], folderId: string | null) => {
    const ids = mediaIdsOf(assets);
    if (!onUpdateMedia || ids.size === 0) return;
    onUpdateMedia((items) => moveToFolder(items, ids, folderId));
    const name = folders.find((folder) => folder.id === folderId)?.name;
    setNotice(`${ids.size} item${ids.size === 1 ? '' : 's'} ${name ? `moved to “${name}”` : 'taken out of the folder'}.`);
  };
  const selectedItem = selected?.origin === 'current' && selected.media ? mediaItems.find((item) => item.id === selected.media!.id) : undefined;

  const assetPacks = useMemo(() => [...BUILTIN_ASSET_PACKS, ...importedPacks], [importedPacks]);
  const selectedPack = useMemo(() => assetPacks.find((pack) => pack.id === selectedPackId) || assetPacks[0], [assetPacks, selectedPackId]);
  const selectedPackIsImported = Boolean(selectedPack && importedPacks.some((pack) => pack.id === selectedPack.id));

  useEffect(() => {
    if (assetPacks.length > 0 && !assetPacks.some((pack) => pack.id === selectedPackId)) setSelectedPackId(assetPacks[0].id);
  }, [assetPacks, selectedPackId]);

  // Keyboard: arrows move selection, space quick-looks, escape clears.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (isWindowOpen()) return;
      // While quick look is open, Escape closes it first (focus may be on the player or its buttons).
      if (quickLook && event.key === 'Escape') { event.preventDefault(); setQuickLook(null); return; }
      // Ctrl/Cmd+Shift+E saves the quick-look frame, as in the Edit source monitor.
      if (quickLook?.frame && onAddGeneratedMedia && !event.defaultPrevented && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        if (!event.repeat) void saveQuickLookFrameRef.current();
        return;
      }
      if (!gridRef.current?.contains(document.activeElement) && document.activeElement !== document.body) return;
      if (event.key === 'Escape') { setQuickLook(null); setSelectedId(null); setPicked(new Set()); return; }
      if (event.key === ' ' && selected?.url) { event.preventDefault(); if (quickLook) setQuickLook(null); else openQuickLook(selected); return; }
      const index = filteredAssets.findIndex((asset) => asset.id === selectedId);
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { event.preventDefault(); setPicked(new Set()); setSelectedId(filteredAssets[Math.min(filteredAssets.length - 1, index + 1)]?.id || null); }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { event.preventDefault(); setPicked(new Set()); setSelectedId(filteredAssets[Math.max(0, index - 1)]?.id || null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filteredAssets, onAddGeneratedMedia, quickLook, selected, selectedId]);

  const renderPreview = (asset: LibraryAsset) => {
    // Looking at the Library must not contact the sites that a project which is not open names (#269).
    if (isOfAnotherSite(asset)) return <div className="lib-card__placeholder" title="This file is on the internet. Open its project to see it."><BoxIcon className="w-7 h-7" /><span>On the web</span></div>;
    if (isExrMedia(asset)) return <div className="lib-card__placeholder"><ImageIcon className="w-7 h-7" /><span>EXR</span></div>;
    if ((asset.kind === 'image' || asset.kind === 'reference') && asset.url && !isArchiveAsset(asset) && isLikelyImageUrl(asset.url)) {
      return <img src={asset.url} className="lib-card__media" alt="" loading="lazy" draggable={false} />;
    }
    if (asset.kind === 'video' && asset.url && !isArchiveAsset(asset)) {
      return <video src={asset.url} className="lib-card__media" muted playsInline preload="metadata" onMouseEnter={(e) => { void e.currentTarget.play().catch(() => undefined); }} onMouseLeave={(e) => { e.currentTarget.pause(); e.currentTarget.currentTime = 0; }} />;
    }
    if (isArchiveAsset(asset)) return <div className="lib-card__placeholder"><BoxIcon className="w-7 h-7" /><span>{/\.(glb|gltf|fbx|obj)/i.test(asset.url || asset.name) ? '3D' : 'Archive'}</span></div>;
    if (asset.kind === 'audio') return <div className="lib-card__placeholder"><MusicNoteIcon className="w-7 h-7" /><span>Audio</span></div>;
    return <div className="lib-card__placeholder"><BoxIcon className="w-7 h-7" /></div>;
  };

  const kindIcon = (kind: LibraryAssetKind) => (kind === 'image' ? ImageIcon : kind === 'video' ? VideoIcon : kind === 'reference' ? TagIcon : MusicNoteIcon);

  const runStockSearch = async (query: string, orientation: UnsplashOrientation) => {
    const hasKey = hasUnsplashAccessKey();
    setUnsplashReady(hasKey);
    if (!hasKey) {
      setStockStatus('Add an Unsplash Access Key in Settings to search stock photos.');
      return;
    }
    setIsStockLoading(true);
    setStockStatus('Searching Unsplash…');
    try {
      const results = await searchUnsplashPhotos(query, { orientation, perPage: 18 });
      setStockResults(results);
      setStockStatus(results.length > 0 ? `${results.length} photos` : 'No photos found.');
    } catch (error) {
      setStockStatus(error instanceof Error ? error.message : 'Unsplash search failed.');
    } finally {
      setIsStockLoading(false);
    }
  };

  const handleAddStockImage = async (asset: UnsplashStockAsset) => {
    if (!onAddStockImage) return;
    setStockStatus(`Adding "${asset.name}"…`);
    try {
      await trackUnsplashDownload(asset.downloadLocation);
      onAddStockImage(buildUnsplashMediaItem(asset));
      setStockStatus(`Added "${asset.name}" to the library.`);
    } catch (error) {
      setStockStatus(error instanceof Error ? error.message : 'Could not add Unsplash photo.');
    }
  };

  const handleDownloadStockImage = async (asset: UnsplashStockAsset) => {
    try {
      const trackedUrl = await trackUnsplashDownload(asset.downloadLocation);
      window.open(trackedUrl || asset.fullUrl || asset.url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      setStockStatus(error instanceof Error ? error.message : 'Could not open download.');
    }
  };

  const handleDownloadPackManifest = (pack: AssetPack) => {
    const blob = new Blob([JSON.stringify(buildAssetPackManifest(pack), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${pack.id}.asset-pack.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const handleImportPackManifest = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    try {
      const pack = normalizeAssetPackManifest(JSON.parse(await file.text()));
      setImportedPacks((current) => {
        const next = upsertImportedAssetPack(current, pack);
        saveImportedAssetPacks(next);
        return next;
      });
      setSelectedPackId(pack.id);
      setPackStatus(`Imported pack: ${pack.label}`);
    } catch (error) {
      setPackStatus(error instanceof Error ? error.message : 'Could not import asset pack manifest.');
    }
  };

  const handleRemoveImportedPack = (packId: string) => {
    const next = importedPacks.filter((pack) => pack.id !== packId);
    setImportedPacks(next);
    saveImportedAssetPacks(next);
    if (selectedPackId === packId) setSelectedPackId(BUILTIN_ASSET_PACKS[0]?.id || next[0]?.id || '');
    setPackStatus('Pack removed.');
  };

  const handleUsePackItem = (item: AssetPackItem) => {
    if (item.stockPreset) {
      const orientation = item.stockPreset.orientation || stockOrientation;
      setStockQuery(item.stockPreset.query);
      setStockOrientation(orientation);
      setCollection('stock');
      void runStockSearch(item.stockPreset.query, orientation);
      return;
    }
    const url = item.downloadUrl || item.sourcePageUrl || item.url;
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  const collections: Array<{ id: Collection; label: string; count?: number; icon: React.FC<{ className?: string }> }> = [
    { id: 'all', label: 'All assets', count: counts.all, icon: GridIcon },
    { id: 'image', label: 'Images', count: counts.image, icon: ImageIcon },
    { id: 'video', label: 'Videos', count: counts.video, icon: VideoIcon },
    { id: 'audio', label: 'Audio', count: counts.audio, icon: MusicNoteIcon },
    { id: 'reference', label: 'References', count: counts.reference, icon: TagIcon },
    { id: 'shots', label: 'Shots', count: counts.shots, icon: ListIcon },
    { id: 'generated', label: 'Generated', count: counts.generated, icon: BoxIcon },
    { id: 'archived', label: 'Archived', count: counts.archived, icon: FolderIcon },
  ];

  const renderStock = () => (
    <div className="lib-stock">
      <form className="lib-stock__form" onSubmit={(e) => { e.preventDefault(); void runStockSearch(stockQuery, stockOrientation); }}>
        <input value={stockQuery} onChange={(e) => setStockQuery(e.target.value)} placeholder="Search Unsplash" className="app-input app-input--compact flex-1" />
        <select value={stockOrientation} onChange={(e) => setStockOrientation(e.target.value as UnsplashOrientation)} className="app-select app-select--compact">
          <option value="landscape">Landscape</option>
          <option value="portrait">Portrait</option>
          <option value="squarish">Square</option>
        </select>
        <button type="submit" className="app-button app-primary text-xs" disabled={isStockLoading || !stockQuery.trim()}>{isStockLoading ? 'Searching…' : 'Search'}</button>
      </form>
      {!unsplashReady && <p className="lib-note lib-note--warn">Add your Unsplash Access Key in Settings (Access Key only).</p>}
      {stockStatus && <p className="lib-note">{stockStatus}</p>}
      <div className={`lib-grid lib-grid--${density}`}>
        {stockResults.map((asset) => (
          <div key={asset.id} className="lib-card">
            <button type="button" className="lib-card__frame" onClick={() => setQuickLook({ url: asset.url, name: asset.name, kind: 'image' })}>
              <img src={asset.previewUrl} alt="" className="lib-card__media" loading="lazy" />
              <span className="lib-card__badge">Unsplash</span>
            </button>
            <div className="lib-card__meta">
              <span className="lib-card__name" title={asset.name}>{asset.name}</span>
              <span className="lib-card__sub"><a href={asset.photographerUrl} target="_blank" rel="noreferrer">{asset.photographerName}</a></span>
            </div>
            <div className="lib-card__actions">
              <button type="button" className="lib-card__action lib-card__action--primary" onClick={() => void handleAddStockImage(asset)} disabled={!onAddStockImage}>Add</button>
              <button type="button" className="lib-card__action" onClick={() => void handleDownloadStockImage(asset)}><DownloadIcon className="w-3.5 h-3.5" /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const renderPacks = () => (
    <div className="lib-packs">
      <div className="lib-packs__list">
        {assetPacks.map((pack) => (
          <button key={pack.id} type="button" className={`lib-packs__item ${selectedPack?.id === pack.id ? 'lib-packs__item--active' : ''}`} onClick={() => setSelectedPackId(pack.id)}>
            <span className="lib-packs__name">{pack.label}</span>
            <span className="lib-packs__meta">{pack.provider} · {formatPackCounts(pack)}</span>
          </button>
        ))}
        <input ref={packImportInputRef} type="file" accept=".json,application/json" className="hidden" onChange={handleImportPackManifest} />
        <button type="button" className="app-button app-secondary text-xs mt-2" onClick={() => packImportInputRef.current?.click()}><UploadIcon className="w-3.5 h-3.5" /> Import pack</button>
        {packStatus && <p className="lib-note">{packStatus}</p>}
      </div>
      {selectedPack && (
        <div className="lib-packs__detail">
          <div className="lib-packs__head">
            <div>
              <h3>{selectedPack.label}</h3>
              <p>{selectedPack.description}</p>
              <p className="lib-note">{selectedPack.license}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <a className="app-button app-tertiary text-xs" href={selectedPack.sourceUrl} target="_blank" rel="noreferrer">Source</a>
              {selectedPack.downloadUrl && <button type="button" className="app-button app-secondary text-xs" onClick={() => window.open(selectedPack.downloadUrl, '_blank', 'noopener,noreferrer')}><DownloadIcon className="w-3.5 h-3.5" /> Download</button>}
              <button type="button" className="app-button app-tertiary text-xs" onClick={() => handleDownloadPackManifest(selectedPack)}>Manifest</button>
              {selectedPackIsImported && <button type="button" className="app-button app-tertiary text-xs" onClick={() => handleRemoveImportedPack(selectedPack.id)}>Remove</button>}
            </div>
          </div>
          <div className={`lib-grid lib-grid--${density}`}>
            {selectedPack.items.map((item) => (
              <div key={item.id} className="lib-card">
                <div className="lib-card__frame">
                  {item.previewUrl ? <img src={item.previewUrl} alt="" className="lib-card__media" loading="lazy" /> : <div className="lib-card__placeholder"><BoxIcon className="w-7 h-7" /></div>}
                  <span className="lib-card__badge">{ASSET_PACK_TYPE_LABELS[item.type]}</span>
                </div>
                <div className="lib-card__meta">
                  <span className="lib-card__name" title={item.label}>{item.label}</span>
                  <span className="lib-card__sub">{formatBytes(item.fileSizeBytes) || item.license || item.provider}</span>
                </div>
                <div className="lib-card__actions">
                  <button type="button" className="lib-card__action lib-card__action--primary" onClick={() => handleUsePackItem(item)} disabled={!(item.stockPreset || item.downloadUrl || item.sourcePageUrl || item.url)}>
                    {item.stockPreset ? 'Search' : item.downloadUrl ? 'Download' : 'Open'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="lib-workspace">
      <aside className="lib-sidebar">
        <div className="lib-sidebar__search">
          <SearchIcon className="w-4 h-4 app-muted" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="lib-sidebar__input" />
          {search && <button type="button" className="toolbar-button toolbar-button--icon" onClick={() => setSearch('')} aria-label="Clear search"><XIcon className="w-3.5 h-3.5" /></button>}
        </div>
        <div className="lib-sidebar__label">Library</div>
        <ul className="lib-sidebar__list" role="list">
          {collections.map((entry) => (
            <li key={entry.id}>
              <button type="button" className={`lib-sidebar__item ${collection === entry.id ? 'lib-sidebar__item--active' : ''}`} onClick={() => setCollection(entry.id)}>
                <entry.icon className="lib-sidebar__icon" />
                <span className="lib-sidebar__text">{entry.label}</span>
                {typeof entry.count === 'number' && <span className="lib-sidebar__count">{entry.count}</span>}
              </button>
            </li>
          ))}
        </ul>
        {onChangeFolders && onUpdateMedia && (
          <FolderSidebar key={currentProjectPath || 'unsaved'} folders={folders} counts={folderCounts} active={collection.startsWith('folder:') ? collection.slice(7) : null}
            onOpen={(id) => { setCollection(`folder:${id}`); setPicked(new Set()); }}
            onSave={(folder) => { const next = saveFolder(folders, folder); if (typeof next === 'string') return next; onChangeFolders(next); return null; }}
            onDelete={(folder) => {
              const inside = folderCounts.get(folder.id) || 0;
              if (inside > 0 && !window.confirm(`Delete the folder “${folder.name}”? Its ${inside} item${inside === 1 ? '' : 's'} stay${inside === 1 ? 's' : ''} in the Library.`)) return;
              onUpdateMedia((items) => moveToFolder(items, new Set(items.filter((item) => item.folderId === folder.id).map((item) => item.id)), null));
              onChangeFolders(folders.filter((entry) => entry.id !== folder.id));
              if (collection === `folder:${folder.id}`) setCollection('all');
            }}
            onDropItems={(folderId) => moveAssets(draggedRef.current, folderId)} />
        )}
        <div className="lib-sidebar__label">Sources</div>
        <ul className="lib-sidebar__list" role="list">
          <li><button type="button" className={`lib-sidebar__item ${collection === 'local' ? 'lib-sidebar__item--active' : ''}`} onClick={() => setCollection('local')}><SearchIcon className="lib-sidebar__icon" /><span className="lib-sidebar__text">Local library · AI search</span></button></li>
          <li><button type="button" className={`lib-sidebar__item ${collection === 'stock' ? 'lib-sidebar__item--active' : ''}`} onClick={() => setCollection('stock')}><SearchIcon className="lib-sidebar__icon" /><span className="lib-sidebar__text">Unsplash stock</span></button></li>
          <li><button type="button" className={`lib-sidebar__item ${collection === 'packs' ? 'lib-sidebar__item--active' : ''}`} onClick={() => setCollection('packs')}><BoxIcon className="lib-sidebar__icon" /><span className="lib-sidebar__text">Asset packs</span><span className="lib-sidebar__count">{assetPacks.length}</span></button></li>
        </ul>
        <div className="lib-sidebar__foot">
          {isLoading && <span>Loading other projects…</span>}
          {loadError && <span>{loadError}</span>}
          {!isLoading && !loadError && recentProjects.length === 0 && <span>Save a project to grow the library across projects.</span>}
        </div>
      </aside>

      <div className="lib-main">
        <div className="lib-toolbar">
          <div className="lib-toolbar__title">
            {collection.startsWith('folder:') ? folders.find((folder) => `folder:${folder.id}` === collection)?.name : collection === 'local' ? 'Local library' : collection === 'stock' ? 'Unsplash stock' : collection === 'packs' ? 'Asset packs' : collections.find((c) => c.id === collection)?.label}
            <span className="lib-toolbar__count">{collection === 'local' ? '' : collection === 'stock' ? stockResults.length : collection === 'packs' ? assetPacks.length : filteredAssets.length}</span>
          </div>
          <div className="lib-toolbar__controls">
            {onImportFiles && (
              <>
                <input ref={mediaImportInputRef} type="file" multiple accept="video/*,image/*,audio/*" className="hidden" data-testid="library-import-input" onChange={(e) => { void importFiles(e.target.files); e.target.value = ''; }} />
                <button type="button" className="app-button app-secondary text-xs" data-testid="library-import-button" disabled={isImporting} onClick={() => mediaImportInputRef.current?.click()} title="Import video, image or audio files into this project (or drop them on the library)">
                  <UploadIcon className="w-3.5 h-3.5" /> {isImporting ? 'Importing…' : 'Import media'}
                </button>
              </>
            )}
            {collection !== 'stock' && collection !== 'packs' && collection !== 'local' && (
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="app-select app-select--compact" aria-label="Sort">
                <option value="recent">Recent first</option>
                <option value="name">Name</option>
                <option value="project">Project</option>
              </select>
            )}
            <div className="toolbar-segmented" role="radiogroup" aria-label="Thumbnail size">
              {(['small', 'medium', 'large'] as Density[]).map((size) => (
                <button key={size} type="button" role="radio" aria-checked={density === size} className={`toolbar-segmented__item ${density === size ? 'toolbar-segmented__item--active' : ''}`} onClick={() => setDensity(size)} title={`${size} thumbnails`}>
                  {size === 'small' ? 'S' : size === 'medium' ? 'M' : 'L'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div
          className={`lib-content ${isDragOver ? 'lib-content--drop' : ''}`}
          ref={gridRef}
          tabIndex={0}
          onDragOver={onImportFiles ? (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setIsDragOver(true); } } : undefined}
          onDragLeave={onImportFiles ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragOver(false); } : undefined}
          onDrop={onImportFiles ? (e) => { if (e.dataTransfer.files.length === 0) return; e.preventDefault(); setIsDragOver(false); void importFiles(e.dataTransfer.files); } : undefined}
        >
          {collection === 'local' ? <LocalLibraryPanel density={density} onAdd={onAddStockImage} /> : collection === 'stock' ? renderStock() : collection === 'packs' ? renderPacks() : (
            <>
              {(tagGroups.length > 0 || tagFilter.length > 0) && (
                <div className="lib-filter" data-testid="library-filter">
                  <select value="" className="app-select app-select--compact" aria-label="Filter by tag" data-testid="library-filter-select" onChange={(event) => { const tag = event.target.value; if (tag) { setTagFilter((prev) => [...new Set([...prev, tag])]); setPicked(new Set()); } }}>
                    <option value="">Filter by tag…</option>
                    {tagGroups.map((group) => <optgroup key={group.name} label={group.name}>{group.tags.filter(([tag]) => !tagFilter.includes(tag)).map(([tag, count]) => <option key={tag} value={tag}>{`${tag} (${count})`}</option>)}</optgroup>)}
                  </select>
                  {tagFilter.map((tag) => <span key={tag} className="lib-tag">{tag}<button type="button" onClick={() => setTagFilter((prev) => prev.filter((entry) => entry !== tag))} aria-label={`Stop filtering by ${tag}`}>✕</button></span>)}
                  {tagFilter.length > 1 && <button type="button" className="lib-filter__clear" onClick={() => setTagFilter([])}>Clear</button>}
                </div>
              )}
              {filteredAssets.length === 0 ? (
                <div className="lib-empty">
                  <ImageIcon className="w-8 h-8 app-muted" />
                  <p className="font-semibold">{collection === 'archived' && !search ? 'Nothing archived' : tagFilter.length || search ? 'No matches' : collection.startsWith('folder:') ? 'This folder is empty' : 'Nothing here yet'}</p>
                  <p className="app-muted text-sm">{search || tagFilter.length ? 'No assets match your search and tags.' : collection.startsWith('folder:') ? 'Drag files here, or choose this folder in the panel of a file.' : collection === 'archived' ? 'Frames and takes of shots you delete, replace or discard are kept here.' : (onImportFiles ? 'Generate media, use Import media, or drop files here.' : 'Generate or import media and it shows up here automatically.')}</p>
                </div>
              ) : (
                <div className={`lib-grid lib-grid--${density}`}>
                  {filteredAssets.map((asset) => {
                    const Icon = kindIcon(asset.kind);
                    const isSelected = pickedAssets.length ? picked.has(asset.id) : asset.id === selectedId;
                    return (
                      <div
                        key={asset.id}
                        className={`lib-card ${isSelected ? 'lib-card--selected' : ''}`}
                        onClick={(event) => pickAsset(asset, event)}
                        aria-selected={isSelected}
                        draggable={Boolean(onUpdateMedia && folders.length && asset.media && asset.origin === 'current')}
                        onDragStart={(event) => {
                          draggedRef.current = picked.has(asset.id) ? pickedAssets : [asset];
                          event.dataTransfer.setData('application/x-library-items', asset.id);
                          event.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={() => { draggedRef.current = []; }}
                        data-testid="library-card"
                        onDoubleClick={() => openQuickLook(asset)}
                      >
                        <div className="lib-card__frame">
                          {renderPreview(asset)}
                          <span className="lib-card__badge"><Icon className="w-3 h-3" />{asset.detail || asset.kind}</span>
                          {asset.origin === 'recent' && <span className="lib-card__origin">{asset.projectName}</span>}
                          <div className="lib-card__hover">
                            {!isOfAnotherSite(asset) && fileDownload(asset.url) && <a {...fileDownload(asset.url)} className="lib-card__action" onClick={(e) => e.stopPropagation()} title="Download"><DownloadIcon className="w-3.5 h-3.5" /></a>}
                          </div>
                        </div>
                        <div className="lib-card__meta">
                          <span className="lib-card__name" title={asset.name}>{asset.name}</span>
                          <span className="lib-card__sub">{asset.archived ? archiveOriginLabel(asset.archived) : asset.generatedBy || asset.source || asset.projectName}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {pickedAssets.length > 1 && collection !== 'stock' && collection !== 'packs' && collection !== 'local' && (() => {
        const ids = mediaIdsOf(pickedAssets);
        const shared = pickedAssets.filter((asset) => asset.media && asset.origin === 'current').map((asset) => asset.tags || []).reduce<string[] | null>((common, tags) => (common === null ? tags : common.filter((tag) => tags.some((other) => other.toLowerCase() === tag.toLowerCase()))), null) || [];
        return (
          <aside className="lib-inspector lib-inspector--many" data-testid="library-selection">
            <button type="button" className="app-button app-tertiary text-xs lib-inspector__close" onClick={() => { setPicked(new Set()); setSelectedId(null); }}>Close</button>
            <div className="lib-inspector__body">
              <div className="lib-inspector__name">{pickedAssets.length} selected</div>
              {ids.size < pickedAssets.length && <p className="lib-note">{pickedAssets.length - ids.size} of them {pickedAssets.length - ids.size === 1 ? 'is' : 'are'} in use by shots, references or another project and {pickedAssets.length - ids.size === 1 ? 'keeps' : 'keep'} no tags or folder.</p>}
              {onUpdateMedia && ids.size > 0 && <TagEditor tags={shared} known={knownTags} onAdd={(tag) => addTag(mediaItems.filter((item) => ids.has(item.id)), tag)} onRemove={(tag) => onUpdateMedia((items) => withoutTag(items, ids, tag))} />}
              {onUpdateMedia && ids.size > 0 && folders.length > 0 && <FolderSelect folders={folders} value={pickedAssets.filter((asset) => asset.media && asset.origin === 'current').every((asset, _index, list) => asset.folderId === list[0].folderId) ? pickedAssets.find((asset) => asset.media && asset.origin === 'current')?.folderId ?? null : undefined} onMove={(folderId) => moveAssets(pickedAssets, folderId)} />}
              <div className="lib-inspector__actions"><button type="button" className="app-button app-tertiary text-xs" onClick={() => setPicked(new Set())}>Clear selection</button></div>
            </div>
          </aside>
        );
      })()}

      {selected && pickedAssets.length <= 1 && collection !== 'stock' && collection !== 'packs' && (
        <aside className="lib-inspector">
          <button type="button" className="app-button app-tertiary text-xs lib-inspector__close" onClick={() => { setPicked(new Set()); setSelectedId(null); }}>Close</button>
          <div className="lib-inspector__preview">{renderPreview(selected)}</div>
          <div className="lib-inspector__body">
            <div className="lib-inspector__name">{selected.name}</div>
            <dl className="lib-inspector__facts">
              <dt>Type</dt><dd>{selected.detail || selected.kind}</dd>
              <dt>Project</dt><dd>{selected.projectName}</dd>
              {selected.generatedBy && <><dt>Made with</dt><dd>{selected.generatedBy}</dd></>}
              {selected.source && <><dt>Source</dt><dd>{selected.source}</dd></>}
              {selected.archived && <>
                <dt>From</dt><dd>{archiveOriginLabel(selected.archived)}</dd>
                {(selected.archived.sceneNumber !== undefined || selected.archived.scene) && <><dt>Scene</dt><dd>{[selected.archived.sceneNumber, selected.archived.scene].filter((part) => part !== undefined && part !== '').join(' · ')}</dd></>}
                <dt>Archived</dt><dd>{new Date(selected.archived.at).toLocaleString()}</dd>
              </>}
              {selected.origin === 'recent' && selected.projectPath && <><dt>Path</dt><dd className="truncate" title={selected.projectPath}>{selected.projectPath}</dd></>}
            </dl>
            {selectedItem && onUpdateMedia ? (
              <TagEditor key={`tags-${selectedItem.id}`} auto={selected.auto} tags={selectedItem.tags || []} known={knownTags} onAdd={(tag) => addTag([selectedItem], tag)} onRemove={(tag) => onUpdateMedia((items) => withoutTag(items, new Set([selectedItem.id]), tag))} />
            ) : tagNames(selected).length > 0 && <div className="lib-tags"><div className="lib-tags__list">{tagNames(selected).map((tag) => <span key={tag} className="lib-tag lib-tag--auto">{tag}</span>)}</div></div>}
            {selectedItem && onUpdateMedia && folders.length > 0 && <FolderSelect folders={folders} value={selectedItem.folderId ?? null} onMove={(folderId) => moveAssets([selected], folderId)} />}
            {selectedItem && onRestoreToShot && !isArchiveAsset(selected) && <RestoreActions key={`shots-${selectedItem.id}`} item={selectedItem} shots={shotPrompts} onRestore={(target) => setNotice(onRestoreToShot(selectedItem.id, target))} />}
            {isOfAnotherSite(selected) && <p className="lib-note [overflow-wrap:anywhere]">This file is on the internet, at {visible(new URL(selected.url!, window.location.href).host)}. Open “{visible(selected.projectName)}” to see or use it.</p>}
            <div className="lib-inspector__actions">
              {selected.url && !isOfAnotherSite(selected) && <button type="button" className="app-button app-primary text-xs" onClick={() => openQuickLook(selected)}>Quick look</button>}
              {selectedItem && onAddToTimeline && <button type="button" className="app-button app-secondary text-xs" onClick={() => { if (onAddToTimeline(selectedItem.id)) setNotice(`"${selected.name}" is on the timeline.`); }} data-automation-id="library.addToTimeline">Add to timeline</button>}
              {selected.origin === 'recent' && selected.url && !isOfAnotherSite(selected) && onAddFromProject && <button type="button" className="app-button app-secondary text-xs" disabled={isImporting} onClick={() => { void addFromProject(selected); }} data-automation-id="library.addToProject">Add to this project</button>}
              {!isOfAnotherSite(selected) && fileDownload(selected.url) && <a {...fileDownload(selected.url)} className="app-button app-tertiary text-xs">Download</a>}
            </div>
          </div>
        </aside>
      )}

      {notice && <div className="lib-toast" role="status" data-automation-id="library.notice">{notice.text}</div>}

      {quickLook && (
        <div className="lib-quicklook" onClick={() => setQuickLook(null)}>
          <div className={`lib-quicklook__panel ${quickLookSize && quickLookSize.width <= 640 ? 'lib-quicklook__panel--small' : ''}`} onClick={(e) => e.stopPropagation()}>
            <div className="lib-quicklook__head">
              <span>{quickLook.name}</span>
              {quickLookSize && <small data-testid="quick-look-size">{quickLookSize.width} × {quickLookSize.height} px</small>}
              {quickLook.frame && onAddGeneratedMedia && (
                <button
                  type="button"
                  className="app-button app-secondary text-xs lib-quicklook__action"
                  onClick={() => { void saveQuickLookFrame(); }}
                  disabled={savingFrame}
                  title="Save the current frame as a project image (Ctrl/Cmd+Shift+E)"
                  data-automation-id="library.quicklook.saveFrame"
                >
                  {savingFrame ? 'Saving…' : 'Save frame'}
                </button>
              )}
              <button type="button" className="toolbar-button toolbar-button--icon" onClick={() => setQuickLook(null)} aria-label="Close"><XIcon className="w-4 h-4" /></button>
            </div>
            <div className={`lib-quicklook__body ${quickLook.kind === 'audio' ? '' : 'lib-quicklook__body--stage'}`}>
              {quickLook.kind === 'video' ? <video ref={quickLookVideoRef} src={quickLook.url} controls autoPlay onLoadedMetadata={({ currentTarget }) => setQuickLookSize({ url: quickLook.url, width: currentTarget.videoWidth, height: currentTarget.videoHeight })} /> : quickLook.kind === 'audio' ? <audio src={quickLook.url} controls /> : <MediaImage item={quickLook} alt={quickLook.name} onLoad={({ currentTarget }) => setQuickLookSize({ url: quickLook.url, width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })} />}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AssetLibraryWorkspace;
