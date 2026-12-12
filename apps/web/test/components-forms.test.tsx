import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Avatar, initialsOf } from '../src/components/Avatar';
import { Badge } from '../src/components/Badge';
import { ConfirmDialog } from '../src/components/ConfirmDialog';
import { Dialog } from '../src/components/Dialog';
import { EmptyState } from '../src/components/EmptyState';
import { LockIcon } from '../src/components/LockIcon';
import { Menu } from '../src/components/Menu';
import { NoPermission } from '../src/components/NoPermission';
import { RadioGroup } from '../src/components/RadioGroup';
import { TextField } from '../src/components/TextField';

afterEach(cleanup);

describe('Dialog', () => {
  it('is labelled by its title, focuses the first field and returns focus on close', () => {
    function Host(): React.ReactElement {
      const [isOpen, setIsOpen] = useState(false);
      return (
        <>
          <button
            onClick={() => {
              setIsOpen(true);
            }}
          >
            Open
          </button>
          {isOpen ? (
            <Dialog
              title="Rename"
              onClose={() => {
                setIsOpen(false);
              }}
            >
              <input aria-label="Name" />
              <button>Save</button>
            </Dialog>
          ) : null}
        </>
      );
    }
    render(<Host />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Rename' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('focuses the title when there is no field and keeps Tab inside', () => {
    render(
      <Dialog title="Notice" onClose={vi.fn()}>
        <button>First</button>
        <button>Last</button>
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Notice' }));
    screen.getByRole('button', { name: 'Last' }).focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Last' }));
    fireEvent.keyDown(dialog, { key: 'Tab' });
    fireEvent.keyDown(dialog, { key: 'a' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
  });
});

describe('ConfirmDialog', () => {
  const base = {
    title: 'Delete x?',
    message: 'Sure?',
    confirmLabel: 'Delete',
    isBusy: false,
    errorText: null,
    onClose: vi.fn(),
  };

  it('needs no typing when no confirmation text is required', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog {...base} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('enables the danger button only after the exact text is typed and shows errors', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        {...base}
        errorText="Nope"
        typedConfirmation={{ text: 'Team', label: 'Type the name' }}
        onConfirm={onConfirm}
      />,
    );
    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.submit(button.closest('form') as HTMLFormElement);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Type the name' }), {
      target: { value: 'Team' },
    });
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('alert').textContent).toBe('Nope');
    fireEvent.click(button);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('does not confirm twice while busy', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog {...base} isBusy onConfirm={onConfirm} />);
    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.submit(button.closest('form') as HTMLFormElement);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('Menu', () => {
  const items = [
    { label: 'One', onSelect: vi.fn() },
    { label: 'Two', onSelect: vi.fn() },
  ];

  it('opens on click, moves with arrow keys, wraps, and closes on Escape', () => {
    render(<Menu label="Actions" items={items} />);
    const trigger = screen.getByRole('button', { name: 'Actions' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const first = screen.getByRole('menuitem', { name: 'One' });
    const second = screen.getByRole('menuitem', { name: 'Two' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'x' });
    fireEvent.keyDown(second, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('runs the picked item and closes; the glyph is hidden behind the label', () => {
    render(<Menu label="Add server" glyph="+" items={items} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add server' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Two' }));
    expect(items[1]?.onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when the pointer goes down outside but not inside', () => {
    render(<Menu label="Actions" items={items} />);
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    fireEvent.mouseDown(screen.getByRole('menu'));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('form controls', () => {
  it('TextField links its label and hint and reports changes', () => {
    const onChange = vi.fn();
    render(<TextField label="Name" hint="Be brief" value="a" onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Name' });
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByText('Be brief').id);
    fireEvent.change(input, { target: { value: 'ab' } });
    expect(onChange).toHaveBeenCalledWith('ab');
  });

  it('TextField without a hint has no description', () => {
    render(<TextField label="Name" value="" onChange={vi.fn()} />);
    expect(screen.getByRole('textbox').getAttribute('aria-describedby')).toBeNull();
  });

  it('RadioGroup is a labelled group with hints and reports the choice', () => {
    const onChange = vi.fn();
    render(
      <RadioGroup
        legend="Who"
        value="a"
        onChange={onChange}
        options={[
          { value: 'a', label: 'Alpha', hint: 'First' },
          { value: 'b', label: 'Beta' },
        ]}
      />,
    );
    expect(screen.getByRole('group', { name: 'Who' })).toBeTruthy();
    const alpha = screen.getByRole('radio', { name: 'Alpha' });
    expect(alpha.getAttribute('aria-describedby')).toBe(screen.getByText('First').id);
    expect(screen.getByRole('radio', { name: 'Beta' }).getAttribute('aria-describedby')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Beta' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});

describe('small display components', () => {
  it('Avatar shows up to two initials, hidden from assistive technology', () => {
    expect(initialsOf('  design   team room ')).toBe('DT');
    expect(initialsOf('')).toBe('');
    const { container } = render(<Avatar name="Book club" />);
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('BC');
  });

  it('Badge caps at 99+ and speaks its noun', () => {
    render(<Badge count={120} noun="unread" />);
    expect(screen.getByText('99+').textContent).toContain('unread');
    cleanup();
    render(<Badge count={3} noun="unread" />);
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('LockIcon has the accessible text Private channel', () => {
    render(<LockIcon />);
    expect(screen.getByText('Private channel')).toBeTruthy();
  });

  it('EmptyState says what to do and runs the action', () => {
    const onClick = vi.fn();
    render(<EmptyState message="Nothing yet" actions={[{ label: 'Create', onClick }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(onClick).toHaveBeenCalled();
    cleanup();
    render(<EmptyState message="Just words" />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('NoPermission explains who can do it', () => {
    render(<NoPermission message="Only owners" />);
    expect(screen.getByRole('heading', { name: 'No permission' })).toBeTruthy();
    expect(screen.getByText('Only owners')).toBeTruthy();
  });
});
