import type { ReactElement } from 'react';

/** Top-level page frame; screens are mounted inside it in later phases. */
export function AppShell(): ReactElement {
  return (
    <main>
      <h1>Chatlab</h1>
    </main>
  );
}
