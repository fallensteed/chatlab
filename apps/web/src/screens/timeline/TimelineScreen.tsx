import { useRef, useState } from 'react';
import type { ReactElement, SyntheticEvent } from 'react';
import type { MemberRole, MessageView } from '@chatlab/contracts';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/ErrorState';
import { NoPermission } from '../../components/NoPermission';
import { Skeleton } from '../../components/Skeleton';
import type { PendingMessage } from '../../realtime/timeline-store';
import { visibleMessages } from '../../realtime/timeline-store';
import { AttachmentChips } from './AttachmentChips';
import { AttachmentRow } from './AttachmentRow';
import { timelineStrings as text } from './strings';
import { useUploads } from './use-uploads';
import { useTimeline } from './use-timeline';
import type { TimelineHandle } from './use-timeline';

type TimelineScreenProps = Readonly<{ channelId: string; userId: string; role: MemberRole }>;

const MODERATOR_ROLES: readonly MemberRole[] = ['owner', 'admin', 'moderator'];

const formatTime = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });

type RowProps = Readonly<{
  message: MessageView;
  isAuthor: boolean;
  canDelete: boolean;
  onEdit: (body: string) => void;
  onDelete: () => void;
}>;

type EditFormProps = Readonly<{
  initial: string;
  onSave: (body: string) => void;
  onCancel: () => void;
}>;

function EditForm({ initial, onSave, onCancel }: EditFormProps): ReactElement {
  const [body, setBody] = useState(initial);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(body);
      }}
    >
      <textarea
        aria-label={text.editLabel}
        value={body}
        onChange={(event) => {
          setBody(event.target.value);
        }}
      />
      <Button type="submit" variant="primary">
        {text.save}
      </Button>
      <Button onClick={onCancel}>{text.cancel}</Button>
    </form>
  );
}

type ActionsProps = Readonly<{
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
}>;

function MessageActions({ canEdit, canDelete, onEdit, onDelete }: ActionsProps): ReactElement {
  return (
    <>
      {canEdit ? (
        <Button variant="quiet" onClick={onEdit}>
          {text.edit}
        </Button>
      ) : null}
      {canDelete ? (
        <Button variant="quiet" onClick={onDelete}>
          {text.delete}
        </Button>
      ) : null}
    </>
  );
}

function MessageAttachments({
  attachments,
}: Readonly<{ attachments: MessageView['attachments'] }>): ReactElement | null {
  if (attachments.length === 0) return null;
  return (
    <ul aria-label={text.attachmentsOfMessage}>
      {attachments.map((attachment) => (
        <AttachmentRow key={attachment.id} attachment={attachment} />
      ))}
    </ul>
  );
}

function MessageRow({ message, isAuthor, canDelete, onEdit, onDelete }: RowProps): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  if (message.state === 'deleted') {
    return <li className="message message-deleted">{text.deleted}</li>;
  }
  return (
    <li className="message">
      <strong>{message.author.displayName}</strong>{' '}
      <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
      {message.editedAt === null ? null : <span> ({text.edited})</span>}
      {draft === null ? (
        <p className="message-body">{message.body}</p>
      ) : (
        <EditForm
          initial={draft}
          onSave={(body) => {
            onEdit(body);
            setDraft(null);
          }}
          onCancel={() => {
            setDraft(null);
          }}
        />
      )}
      <MessageAttachments attachments={message.attachments} />
      <MessageActions
        canEdit={isAuthor && draft === null}
        canDelete={canDelete}
        onEdit={() => {
          setDraft(message.body ?? '');
        }}
        onDelete={onDelete}
      />
    </li>
  );
}

function PendingRow({
  entry,
  handle,
}: Readonly<{ entry: PendingMessage; handle: TimelineHandle }>): ReactElement {
  return (
    <li className="message message-pending">
      <p className="message-body">{entry.body}</p>
      {entry.status === 'sending' ? (
        <span>{text.sending}</span>
      ) : (
        <span role="alert">
          {text.notSent}{' '}
          <Button
            onClick={() => {
              handle.send(entry.body, entry.attachmentIds, entry.clientKey);
            }}
          >
            {text.retry}
          </Button>
          <Button
            onClick={() => {
              handle.discard(entry.clientKey);
            }}
          >
            {text.discard}
          </Button>
        </span>
      )}
    </li>
  );
}

function AttachButton({
  isDisabled,
  onPick,
}: Readonly<{ isDisabled: boolean; onPick: (files: readonly File[]) => void }>): ReactElement {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        data-testid="file-picker"
        onChange={(event) => {
          onPick(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <Button
        disabled={isDisabled}
        onClick={() => {
          picker.current?.click();
        }}
      >
        {text.attach}
      </Button>
    </>
  );
}

function Composer({
  handle,
  channelId,
}: Readonly<{ handle: TimelineHandle; channelId: string }>): ReactElement {
  const [body, setBody] = useState('');
  const uploads = useUploads(channelId);
  const isOffline = handle.connection !== 'online';
  const hasContent = body.trim() !== '' || uploads.readyIds.length > 0;
  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (!hasContent || uploads.isUploading) return;
    handle.send(body.trim(), uploads.readyIds);
    setBody('');
    uploads.clear();
  };
  return (
    <form className="composer" onSubmit={submit}>
      <AttachmentChips chips={uploads.chips} onRetry={uploads.retry} onRemove={uploads.remove} />
      {uploads.hasTooMany ? <p role="status">{text.tooManyFiles}</p> : null}
      <label>
        {text.composerLabel}
        <textarea
          value={body}
          disabled={isOffline}
          onChange={(event) => {
            setBody(event.target.value);
          }}
        />
      </label>
      <AttachButton isDisabled={isOffline} onPick={uploads.add} />
      <Button
        type="submit"
        variant="primary"
        disabled={isOffline || uploads.isUploading || !hasContent}
      >
        {text.send}
      </Button>
    </form>
  );
}

type MessageListProps = Readonly<{
  handle: TimelineHandle;
  userId: string;
  isModerator: boolean;
}>;

function MessageList({ handle, userId, isModerator }: MessageListProps): ReactElement {
  return (
    <ul
      aria-live="polite"
      aria-label={text.region}
      onScroll={(event) => {
        if (event.currentTarget.scrollTop === 0) handle.loadOlder();
      }}
    >
      {visibleMessages(handle.timeline).map((message) => (
        <MessageRow
          key={message.id}
          message={message}
          isAuthor={message.author.id === userId}
          canDelete={message.author.id === userId || isModerator}
          onEdit={(body) => {
            handle.edit(message.id, body);
          }}
          onDelete={() => {
            handle.remove(message.id);
          }}
        />
      ))}
      {handle.timeline.pending.map((entry) => (
        <PendingRow key={entry.clientKey} entry={entry} handle={handle} />
      ))}
    </ul>
  );
}

/** The message list and composer of one open channel. */
export function TimelineScreen({ channelId, userId, role }: TimelineScreenProps): ReactElement {
  const handle = useTimeline(channelId);
  if (handle.view === 'loading') return <Skeleton label={text.loading} />;
  if (handle.view === 'cannotSee') return <NoPermission message={text.cannotSee} />;
  if (handle.view === 'error') {
    return <ErrorState message={text.loadFailed} onRetry={handle.reload} />;
  }
  const isEmpty =
    visibleMessages(handle.timeline).length === 0 && handle.timeline.pending.length === 0;
  const isModerator = MODERATOR_ROLES.includes(role);
  return (
    <section className="timeline" aria-label={text.region}>
      {handle.connection === 'online' ? null : <p role="status">{text.offline}</p>}
      {handle.timeline.nextCursor === null ? null : (
        <Button onClick={handle.loadOlder}>{text.loadOlder}</Button>
      )}
      {isEmpty ? <p>{text.empty}</p> : null}
      <MessageList handle={handle} userId={userId} isModerator={isModerator} />
      <Composer handle={handle} channelId={channelId} />
    </section>
  );
}
