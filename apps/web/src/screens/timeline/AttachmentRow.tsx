import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AttachmentView } from '@chatlab/contracts';
import { fetchDownloadLink } from '../../api';
import { Button } from '../../components/Button';
import { formatSize } from './format-size';
import { ImagePreview } from './ImagePreview';
import { timelineStrings as text } from './strings';

const PREVIEW_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

/** One attachment of a message: a button that asks for the link when clicked, plus an image preview. */
export function AttachmentRow({
  attachment,
}: Readonly<{ attachment: AttachmentView }>): ReactElement {
  const [isRefused, setIsRefused] = useState(false);
  const download = async (): Promise<void> => {
    const link = await fetchDownloadLink(attachment.id);
    setIsRefused(!link.ok);
    if (link.ok) window.open(link.data.url, '_blank', 'noopener');
  };
  return (
    <li className="attachment-row">
      <Button
        variant="quiet"
        onClick={() => {
          void download();
        }}
      >
        {attachment.filename} ({formatSize(attachment.sizeBytes)})
      </Button>
      {isRefused ? <span role="alert">{text.downloadRefused}</span> : null}
      {PREVIEW_TYPES.includes(attachment.contentType) ? (
        <ImagePreview uploadId={attachment.id} filename={attachment.filename} />
      ) : null}
    </li>
  );
}
