import { describe, it, expect, vi } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import {
  ProfilePhotoModal,
  focusDialogEntry,
  handleDialogKeyDown,
  restorePreviousFocus,
  type DialogContainerLike,
  type FocusableElementLike,
} from '../ProfilePhotoModal';

function makeFocusable(
  opts: Partial<FocusableElementLike> = {},
): FocusableElementLike & { focus: ReturnType<typeof vi.fn<() => void>> } {
  return {
    disabled: false,
    tabIndex: 0,
    hasAttribute: () => false,
    getAttribute: () => null,
    isConnected: true,
    ...opts,
    focus: vi.fn<() => void>(opts.focus),
  };
}

function makeDialog(
  focusables: FocusableElementLike[],
): DialogContainerLike & { focus: ReturnType<typeof vi.fn<() => void>> } {
  return {
    focus: vi.fn<() => void>(),
    contains: (node: unknown) => focusables.includes(node as FocusableElementLike),
    querySelectorAll: () => focusables,
  };
}

describe('ProfilePhotoModal accessibility & focus management', () => {
  it('renders dialog semantics only when open', () => {
    expect(
      ReactDOMServer.renderToString(<ProfilePhotoModal isOpen={false} onClose={vi.fn()} />),
    ).toBe('');

    const html = ReactDOMServer.renderToString(
      <ProfilePhotoModal isOpen onClose={vi.fn()} />,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="profile-photo-modal-title"');
    expect(html).toContain('tabindex="-1"');
  });

  it('moves initial focus to first focusable descendant, or dialog container when none exist', () => {
    const closeBtn = makeFocusable();
    const chooseBtn = makeFocusable();
    const dialogWithControls = makeDialog([closeBtn, chooseBtn]);

    focusDialogEntry(dialogWithControls);
    expect(closeBtn.focus).toHaveBeenCalledTimes(1);
    expect(dialogWithControls.focus).not.toHaveBeenCalled();

    const emptyDialog = makeDialog([]);
    focusDialogEntry(emptyDialog);
    expect(emptyDialog.focus).toHaveBeenCalledTimes(1);
  });

  it('traps Tab and Shift+Tab within dialog and handles empty focusable lists safely', () => {
    const first = makeFocusable();
    const middle = makeFocusable();
    const last = makeFocusable();
    const dialog = makeDialog([first, middle, last]);

    // Forward Tab on last element wraps to first
    const tabLastEvent = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() };
    handleDialogKeyDown(tabLastEvent, {
      isBusy: false,
      dialogEl: dialog,
      activeElement: last,
      onClose: vi.fn(),
    });
    expect(tabLastEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(first.focus).toHaveBeenCalledTimes(1);

    // Shift+Tab on first element wraps to last
    const shiftTabFirstEvent = { key: 'Tab', shiftKey: true, preventDefault: vi.fn() };
    handleDialogKeyDown(shiftTabFirstEvent, {
      isBusy: false,
      dialogEl: dialog,
      activeElement: first,
      onClose: vi.fn(),
    });
    expect(shiftTabFirstEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(last.focus).toHaveBeenCalledTimes(1);

    // Tab when focus escaped outside dialog brings it back inside
    const outsideEl = makeFocusable();
    const tabOutsideEvent = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() };
    handleDialogKeyDown(tabOutsideEvent, {
      isBusy: false,
      dialogEl: dialog,
      activeElement: outsideEl,
      onClose: vi.fn(),
    });
    expect(tabOutsideEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(first.focus).toHaveBeenCalledTimes(2);

    // Tab when no focusable descendants exist focuses the dialog container
    const emptyDialog = makeDialog([]);
    const tabEmptyEvent = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() };
    handleDialogKeyDown(tabEmptyEvent, {
      isBusy: true,
      dialogEl: emptyDialog,
      activeElement: null,
      onClose: vi.fn(),
    });
    expect(tabEmptyEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(emptyDialog.focus).toHaveBeenCalledTimes(1);

    // Tab and Shift+Tab on a single-focusable dialog keep focus trapped on that element
    const onlyBtn = makeFocusable();
    const singleDialog = makeDialog([onlyBtn]);
    const tabSingle = { key: 'Tab', shiftKey: false, preventDefault: vi.fn() };
    handleDialogKeyDown(tabSingle, {
      isBusy: false,
      dialogEl: singleDialog,
      activeElement: onlyBtn,
      onClose: vi.fn(),
    });
    expect(tabSingle.preventDefault).toHaveBeenCalledTimes(1);
    expect(onlyBtn.focus).toHaveBeenCalledTimes(1);

    const shiftTabSingle = { key: 'Tab', shiftKey: true, preventDefault: vi.fn() };
    handleDialogKeyDown(shiftTabSingle, {
      isBusy: false,
      dialogEl: singleDialog,
      activeElement: onlyBtn,
      onClose: vi.fn(),
    });
    expect(shiftTabSingle.preventDefault).toHaveBeenCalledTimes(1);
    expect(onlyBtn.focus).toHaveBeenCalledTimes(2);
  });

  it('closes on Escape only when not busy', () => {
    const onClose = vi.fn();
    const dialog = makeDialog([]);

    const busyEsc = { key: 'Escape', preventDefault: vi.fn() };
    handleDialogKeyDown(busyEsc, {
      isBusy: true,
      dialogEl: dialog,
      activeElement: null,
      onClose,
    });
    expect(onClose).not.toHaveBeenCalled();

    const idleEsc = { key: 'Escape', preventDefault: vi.fn() };
    handleDialogKeyDown(idleEsc, {
      isBusy: false,
      dialogEl: dialog,
      activeElement: null,
      onClose,
    });
    expect(idleEsc.preventDefault).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('restores focus to connected trigger element on close/unmount and prefers connected restoreFocusRef target', () => {
    const connectedTrigger = makeFocusable({ isConnected: true });
    restorePreviousFocus(connectedTrigger);
    expect(connectedTrigger.focus).toHaveBeenCalledTimes(1);

    const disconnectedTrigger = makeFocusable({ isConnected: false });
    restorePreviousFocus(disconnectedTrigger);
    expect(disconnectedTrigger.focus).not.toHaveBeenCalled();

    // When opened from a menu item inside a closed dropdown, preferredTarget (header trigger) wins
    const hiddenMenuItem = makeFocusable({ isConnected: true });
    const visibleHeaderTrigger = makeFocusable({ isConnected: true });
    restorePreviousFocus(hiddenMenuItem, visibleHeaderTrigger);
    expect(visibleHeaderTrigger.focus).toHaveBeenCalledTimes(1);
    expect(hiddenMenuItem.focus).not.toHaveBeenCalled();

    // If preferredTarget is disconnected, falls back cleanly to connected previous element
    const disconnectedHeaderTrigger = makeFocusable({ isConnected: false });
    restorePreviousFocus(hiddenMenuItem, disconnectedHeaderTrigger);
    expect(disconnectedHeaderTrigger.focus).not.toHaveBeenCalled();
    expect(hiddenMenuItem.focus).toHaveBeenCalledTimes(1);
  });
});
