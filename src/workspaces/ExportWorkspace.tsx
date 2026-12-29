/**
 * Deliver (#108): the whole timeline as one MP4, or as a file that opens it in DaVinci Resolve with every clip on its own.
 */
import { getPageBarLabel, type UIMode } from '../config/uiModes.ts';
import React, { useMemo, useState } from 'react';
import { backend } from '../backend/client.ts';
import type { MediaItem, TimelineClip, TimelineTrack } from '../types';
import { useFilmState } from '../hooks/useFilmState';
import { removedFromClips, removedNotice } from '../playback/basicClip';
import { cancelFilm, canExportFilm, exportFilm, setFilmSettings, writeResolveFile } from '../services/filmExport';
import { endOfTimeline } from '../utils/basicTimeline';
import { downloadTextFile } from '../utils/fcpxmlExport';
import { onHost } from '../utils/hostFolder';
import { FILM_QUALITIES, FILM_RATES, FILM_SIZES, filmName, hostFolderFor, jobOf, type FilmQuality } from '../utils/filmSettings';
import type { SequenceMarker } from '../utils/markers';
import { useMockNotes } from '../utils/mockMedia';
import { buildResolveFile, type ResolveFormat } from '../utils/resolveFiles';
import { formatTimecode } from '../utils/timecode';
import './edit.css';

type ExportWorkspaceProps = {
  mediaItems: MediaItem[];
  timelineClips: TimelineClip[];
  timelineTracks: TimelineTrack[];
  markers: SequenceMarker[];
  projectPath: string | null;
  projectName: string | null;
  /** The project keeps a mix of the Sound page, which was removed (#107). */
  hasSavedMix: boolean;
  uiMode: UIMode;
};

const folderOf = (path: string) => path.replace(/[/\\][^/\\]*$/, '');

const ExportWorkspace: React.FC<ExportWorkspaceProps> = ({ mediaItems, timelineClips, timelineTracks, markers, projectPath, projectName, hasSavedMix, uiMode }) => {
  const { settings, job: lastJob } = useFilmState();
  const job = jobOf(lastJob, projectPath);
  const [handoff, setHandoff] = useState<{ format: ResolveFormat | null; text: string; isError: boolean }>({ format: null, text: '', isError: false });
  const { notes: mockNotes, isChecking } = useMockNotes(timelineClips, mediaItems, timelineTracks, projectPath);
  const oldLooks = useMemo(() => removedNotice(removedFromClips(timelineClips, mediaItems)), [timelineClips, mediaItems]);
  const project = { mediaItems, timelineClips, timelineTracks, markers, projectPath, projectName };
  const name = filmName(settings.filename, projectName, projectPath);
  const size = FILM_SIZES.find(({ width, height }) => width === settings.width && height === settings.height);
  const isRunning = job.status === 'running';
  const blocked = !timelineClips.length ? 'The timeline is empty.' : isChecking ? 'Checking the media of the film…' : null;
  const filmBlocked = blocked ?? (!canExportFilm() ? 'The MP4 export needs the local server (npm start).' : !projectPath ? 'Save the project first: the film goes to its exports folder.' : null);

  const saveFor = async (format: ResolveFormat) => {
    setHandoff({ format, text: 'Measuring the files…', isError: false });
    try {
      if (!projectPath) {
        const file = await buildResolveFile(format, settings, project);
        downloadTextFile(file.fileName, file.text, file.mimeType);
        setHandoff({ format: null, text: `${file.fileName} saved. ${file.note}`, isError: false });
        return;
      }
      const { fileName, note } = await writeResolveFile(format, project);
      setHandoff({ format: null, text: `Saved in the deliver folder: ${fileName}. ${note}`, isError: false });
    } catch (error) {
      setHandoff({ format: null, text: error instanceof Error ? error.message : String(error), isError: true });
    }
  };

  return (
    <div className="film" data-automation-id="export.page">
      <header>
        <h2>{getPageBarLabel('EXPORT', uiMode)}</h2>
        <p>{timelineClips.length ? `${timelineClips.length} clip${timelineClips.length === 1 ? '' : 's'} · ${formatTimecode(endOfTimeline(timelineClips))}` : 'The timeline is empty: add clips in Edit, or send takes from Filming.'}</p>
      </header>

      {oldLooks && <p className="film__notice" data-testid="removed-notice">From an older version: {oldLooks}. They stay in the project file.</p>}
      {hasSavedMix && <p className="film__notice" data-testid="mix-notice">This project has a mix of the Sound page, which left the app. The film uses the volumes of the clips and the tracks instead.</p>}
      {mockNotes.map((note) => <p key={note} className="film__notice" data-testid="mock-notice">{note}</p>)}

      <section aria-labelledby="film-format">
        <h3 id="film-format">Format</h3>
        <div className="film__fields">
          <label>Name<input className="app-input" value={settings.filename} placeholder={filmName('', projectName, projectPath)} maxLength={120} onChange={(event) => setFilmSettings({ filename: event.target.value })} data-automation-id="export.filename" /></label>
          <label>Size
            <select className="app-select" value={`${settings.width}x${settings.height}`} data-automation-id="export.size" onChange={(event) => { const [width, height] = event.target.value.split('x').map(Number); setFilmSettings({ width, height }); }}>
              {!size && <option value={`${settings.width}x${settings.height}`}>{settings.width} × {settings.height}</option>}
              {FILM_SIZES.map((entry) => <option key={entry.label} value={`${entry.width}x${entry.height}`}>{entry.label}</option>)}
            </select>
          </label>
          <label>Frames per second
            <select className="app-select" value={settings.fps} data-automation-id="export.fps" onChange={(event) => setFilmSettings({ fps: Number(event.target.value) })}>
              {FILM_RATES.map((rate) => <option key={rate} value={rate}>{rate}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section aria-labelledby="film-mp4">
        <h3 id="film-mp4">One video</h3>
        <p>The whole timeline in one MP4 (H.264 and AAC), made on this computer. It goes to the exports folder of the project.</p>
        <div className="film__fields">
          <label>Quality
            <select className="app-select" value={settings.quality} data-automation-id="export.quality" onChange={(event) => setFilmSettings({ quality: event.target.value as FilmQuality })}>
              {FILM_QUALITIES.map((quality) => <option key={quality.id} value={quality.id}>{quality.label}</option>)}
            </select>
          </label>
        </div>
        <div className="film__actions">
          {isRunning
            ? <button type="button" className="app-button" onClick={() => { void cancelFilm(); }} data-automation-id="export.cancel">Cancel</button>
            : <button type="button" className="app-button app-primary" disabled={Boolean(filmBlocked)} onClick={() => { void exportFilm(project); }} data-automation-id="export.start">Export {name}.mp4</button>}
          {isRunning && <progress max={100} value={job.percent} aria-label="Progress of the export" />}
          {isRunning && <span>{Math.round(job.percent)} %</span>}
          {!isRunning && job.status === 'done' && job.outputPath && !backend().hostFolder && <button type="button" className="app-button" onClick={() => { void backend().project?.openFolder?.({ folderPath: folderOf(job.outputPath!) }); }} data-automation-id="export.openFolder">Open its folder</button>}
        </div>
        <p className={job.status === 'error' ? 'film__error' : 'film__status'} role="status" data-automation-id="export.status">
          {isRunning ? 'You can go on working: it keeps going on other pages.' : job.status === 'done' ? `Saved: ${onHost(backend().hostFolder, job.outputPath) ?? job.outputPath}` : job.status === 'cancelled' ? 'Export cancelled.' : job.status === 'error' ? job.error : filmBlocked}
        </p>
      </section>

      <section aria-labelledby="film-resolve">
        <h3 id="film-resolve">DaVinci Resolve</h3>
        <p>The timeline as a file that opens there with each clip, cut, volume and marker. The clips stay where they are; nothing is copied. It goes to the deliver folder of the project, in place of an earlier one of the same name, with a list of the files it uses.</p>
        <div className="film__fields">
          <label className="film__wide">Project folder there
            <input className="app-input" value={hostFolderFor(settings, projectPath)} placeholder={onHost(backend().hostFolder, projectPath) ?? 'Only if Resolve runs on another computer: D:\\Films\\My Film'} onChange={(event) => setFilmSettings({ hostFolder: event.target.value, hostFolderOf: projectPath ?? '' })} data-automation-id="export.hostFolder" />
          </label>
        </div>
        <div className="film__actions">
          <button type="button" className="app-button app-primary" disabled={Boolean(blocked) || handoff.format !== null} onClick={() => { void saveFor('fcpxml'); }} data-automation-id="export.fcpxml">Save .fcpxml</button>
          <button type="button" className="app-button" disabled={Boolean(blocked) || handoff.format !== null} onClick={() => { void saveFor('otio'); }} data-automation-id="export.otio">Save .otio</button>
        </div>
        <p className={handoff.isError ? 'film__error' : 'film__status'} role="status" data-automation-id="export.handoff.status">{handoff.text || blocked}</p>
      </section>
    </div>
  );
};

export default ExportWorkspace;
