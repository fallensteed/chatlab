import { useCallback, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { ErrorCode } from '@chatlab/contracts';
import { completeUpload, createUpload, putFile } from '../../api';

/** The most files one message may carry (contracts: ATTACHMENTS_PER_MESSAGE_MAX). */
export const MAX_ATTACHMENTS = 10;
const FALLBACK_CONTENT_TYPE = 'application/octet-stream';
const FULL = 100;

export type UploadChip = Readonly<{
  key: string;
  file: File;
  status: 'uploading' | 'ready' | 'failed';
  percent: number;
  uploadId: string | null;
  error: ErrorCode | null;
}>;

export type UploadsHandle = Readonly<{
  chips: readonly UploadChip[];
  isUploading: boolean;
  readyIds: readonly string[];
  hasTooMany: boolean;
  add: (files: readonly File[]) => void;
  retry: (key: string) => void;
  remove: (key: string) => void;
  clear: () => void;
}>;

const newChip = (file: File): UploadChip => ({
  key: crypto.randomUUID(),
  file,
  status: 'uploading',
  percent: 0,
  uploadId: null,
  error: null,
});

const failedChip = (chip: UploadChip, error: ErrorCode): UploadChip => ({
  ...chip,
  status: 'failed',
  error,
});

/** Runs create, PUT and complete for one file and reports each change of the chip. */
async function runUpload(
  channelId: string,
  chip: UploadChip,
  update: (change: (current: UploadChip) => UploadChip) => void,
): Promise<void> {
  const { file } = chip;
  const created = await createUpload(channelId, {
    filename: file.name,
    contentType: file.type === '' ? FALLBACK_CONTENT_TYPE : file.type,
    sizeBytes: file.size,
  });
  if (!created.ok) {
    update((current) => failedChip(current, created.code));
    return;
  }
  const stored = await putFile(created.data.putUrl, created.data.putHeaders, file, (percent) => {
    update((current) => ({ ...current, percent }));
  });
  if (!stored) {
    update((current) => failedChip(current, 'UPLOAD_REJECTED'));
    return;
  }
  const completed = await completeUpload(created.data.uploadId);
  if (!completed.ok) {
    update((current) => failedChip(current, completed.code));
    return;
  }
  update((current) => ({
    ...current,
    status: 'ready',
    percent: FULL,
    uploadId: completed.data.id,
  }));
}

const summarise = (chips: readonly UploadChip[]) => ({
  isUploading: chips.some((chip) => chip.status === 'uploading'),
  readyIds: chips.flatMap((chip) => (chip.uploadId === null ? [] : [chip.uploadId])),
});

type ChipsState = readonly [
  readonly UploadChip[],
  Dispatch<SetStateAction<readonly UploadChip[]>>,
  (chip: UploadChip) => void,
];

/** Chip list state plus a starter that runs a chip's upload and writes its progress back. */
function useChipState(channelId: string): ChipsState {
  const [chips, setChips] = useState<readonly UploadChip[]>([]);
  const start = useCallback(
    (chip: UploadChip) => {
      void runUpload(channelId, chip, (change) => {
        setChips((current) => current.map((item) => (item.key === chip.key ? change(item) : item)));
      });
    },
    [channelId],
  );
  return [chips, setChips, start];
}

/** The files attached to the message being written, and their upload progress. */
export function useUploads(channelId: string): UploadsHandle {
  const [chips, setChips, start] = useChipState(channelId);
  const [hasTooMany, setHasTooMany] = useState(false);
  const count = useRef(0);
  count.current = chips.length;

  const add = useCallback(
    (files: readonly File[]) => {
      const room = Math.max(0, MAX_ATTACHMENTS - count.current);
      setHasTooMany(files.length > room);
      const accepted = files.slice(0, room).map(newChip);
      setChips((current) => [...current, ...accepted]);
      accepted.forEach(start);
    },
    [setChips, start],
  );
  const retry = useCallback(
    (key: string) => {
      const chip = chips.find((item) => item.key === key);
      if (chip === undefined) return;
      const fresh = { ...newChip(chip.file), key };
      setChips((current) => current.map((item) => (item.key === key ? fresh : item)));
      start(fresh);
    },
    [chips, setChips, start],
  );
  const remove = useCallback(
    (key: string) => {
      setHasTooMany(false);
      setChips((current) => current.filter((item) => item.key !== key));
    },
    [setChips],
  );
  const clear = useCallback(() => {
    setHasTooMany(false);
    setChips([]);
  }, [setChips]);

  return { chips, ...summarise(chips), hasTooMany, add, retry, remove, clear };
}
