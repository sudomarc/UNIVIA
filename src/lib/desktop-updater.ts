export type DesktopUpdaterDownloadEvent =
  | { event: 'Started'; data: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' };

export type DesktopUpdaterProgress = {
  downloadedBytes: number;
  contentLength: number | null;
};

export function advanceUpdaterProgress(
  current: DesktopUpdaterProgress,
  event: DesktopUpdaterDownloadEvent
): DesktopUpdaterProgress {
  if (event.event === 'Started') {
    const length = event.data.contentLength;
    return {
      downloadedBytes: 0,
      contentLength:
        typeof length === 'number' && Number.isFinite(length) && length > 0 ? length : null,
    };
  }
  if (event.event === 'Finished') {
    return {
      ...current,
      downloadedBytes: current.contentLength ?? current.downloadedBytes,
    };
  }

  const chunkLength = event.data.chunkLength;
  return {
    ...current,
    downloadedBytes:
      current.downloadedBytes + (Number.isFinite(chunkLength) ? Math.max(0, chunkLength) : 0),
  };
}

export function updaterProgressPercent(progress: DesktopUpdaterProgress): number | null {
  if (!progress.contentLength) return null;
  return Math.min(100, Math.floor((progress.downloadedBytes / progress.contentLength) * 100));
}

export function shortReleaseNotes(body: string | undefined, maxLength = 420): string {
  const notes = body?.trim() ?? '';
  if (!notes) return 'Cette version améliore UNIVIA.';
  if (notes.length <= maxLength) return notes;
  return `${notes.slice(0, maxLength).trimEnd()}…`;
}
