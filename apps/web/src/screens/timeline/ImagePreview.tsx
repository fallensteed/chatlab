import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { fetchBlob, fetchDownloadLink } from '../../api';
import { timelineStrings as text } from './strings';

type ImagePreviewProps = Readonly<{ uploadId: string; filename: string }>;

/** Shows an image from memory: fetched uncached into a Blob URL that is revoked on unmount. */
export function ImagePreview({ uploadId, filename }: ImagePreviewProps): ReactElement | null {
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    let objectUrl: string | null = null;
    let isCancelled = false;
    void fetchDownloadLink(uploadId).then(async (link) => {
      if (!link.ok) return;
      const blob = await fetchBlob(link.data.url);
      if (blob === null || isCancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setSource(objectUrl);
    });
    return () => {
      isCancelled = true;
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    };
  }, [uploadId]);
  if (source === null) return null;
  return <img className="attachment-preview" src={source} alt={`${text.previewOf} ${filename}`} />;
}
