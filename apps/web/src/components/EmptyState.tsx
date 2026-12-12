import type { ReactElement } from 'react';
import { Button } from './Button';

export type EmptyAction = Readonly<{ label: string; onClick: () => void }>;

type EmptyStateProps = Readonly<{ message: string; actions?: readonly EmptyAction[] }>;

/** Says what to do next: one sentence and the actions that fill the view. */
export function EmptyState({ message, actions = [] }: EmptyStateProps): ReactElement {
  return (
    <div className="empty-state">
      <p>{message}</p>
      {actions.map((action) => (
        <Button key={action.label} onClick={action.onClick}>
          {action.label}
        </Button>
      ))}
    </div>
  );
}
