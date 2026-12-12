import type { ReactElement } from 'react';
import type { ErrorCode } from '@chatlab/contracts';
import { Button } from '../../components/Button';
import { formatSize } from './format-size';
import { timelineStrings as text } from './strings';
import type { UploadChip } from './use-uploads';

type ChipsProps = Readonly<{
  chips: readonly UploadChip[];
  onRetry: (key: string) => void;
  onRemove: (key: string) => void;
}>;

const ERROR_TEXT: Partial<Record<ErrorCode, string>> = {
  PAYLOAD_TOO_LARGE: text.tooLarge,
  UNSUPPORTED_MEDIA_TYPE: text.typeNotAllowed,
};

const errorText = (code: ErrorCode | null): string =>
  (code === null ? undefined : ERROR_TEXT[code]) ?? text.uploadFailed;

function ChipFailure({
  chip,
  onRetry,
}: Readonly<{ chip: UploadChip; onRetry: () => void }>): ReactElement {
  return (
    <span role="alert">
      {errorText(chip.error)}
      <Button onClick={onRetry}>{text.retry}</Button>
    </span>
  );
}

function ChipProgress({
  name,
  percent,
}: Readonly<{ name: string; percent: number }>): ReactElement {
  return (
    <div
      role="progressbar"
      aria-label={`${text.uploading} ${name}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <span className="progress-fill" style={{ width: `${String(percent)}%` }} />
    </div>
  );
}

function Chip({
  chip,
  onRetry,
  onRemove,
}: Readonly<{ chip: UploadChip } & Omit<ChipsProps, 'chips'>>): ReactElement {
  const { name, size } = chip.file;
  return (
    <li className="attachment-chip">
      <span>
        {name} ({formatSize(size)})
      </span>
      {chip.status === 'uploading' ? <ChipProgress name={name} percent={chip.percent} /> : null}
      {chip.status === 'failed' ? (
        <ChipFailure
          chip={chip}
          onRetry={() => {
            onRetry(chip.key);
          }}
        />
      ) : null}
      <Button
        variant="quiet"
        aria-label={`${text.remove} ${name}`}
        onClick={() => {
          onRemove(chip.key);
        }}
      >
        {text.remove}
      </Button>
    </li>
  );
}

/** The files waiting to be sent with the message, with progress and errors. */
export function AttachmentChips({ chips, onRetry, onRemove }: ChipsProps): ReactElement | null {
  if (chips.length === 0) return null;
  return (
    <ul className="attachment-chips" aria-label={text.attachments}>
      {chips.map((chip) => (
        <Chip key={chip.key} chip={chip} onRetry={onRetry} onRemove={onRemove} />
      ))}
    </ul>
  );
}
