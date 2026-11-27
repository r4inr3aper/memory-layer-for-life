import { render, screen } from '@testing-library/react-native';
import { SettingsMenuModal } from '@/components/common/SettingsMenuModal';

jest.mock('@hugeicons/react-native', () => ({ HugeiconsIcon: () => null }));
jest.mock('@hugeicons/core-free-icons', () => ({}));

const noop = () => {};

// Testing Library 14 renders asynchronously.
async function renderMenu(props: { showChatActions?: boolean; canDeleteChat?: boolean }) {
  await render(
    <SettingsMenuModal
      visible
      top={0}
      onClose={noop}
      onNewChat={noop}
      onOpenSettings={noop}
      onOpenMemories={noop}
      onOpenStory={noop}
      onOpenYourZoop={noop}
      onClearChat={noop}
      onShareChat={noop}
      onDeleteChat={noop}
      {...props}
    />
  );
}

describe('SettingsMenuModal', () => {
  it('offers a new chat and Settings when no chat is on screen', async () => {
    await renderMenu({ showChatActions: false });

    expect(await screen.findByText('New chat')).toBeTruthy();
    expect(screen.getByText('Settings')).toBeTruthy();
    expect(screen.queryByText('Share this chat')).toBeNull();
    expect(screen.queryByText('Clear messages')).toBeNull();
    expect(screen.queryByText('Delete this chat')).toBeNull();
  });

  it('offers the chat actions while a chat is open', async () => {
    await renderMenu({ showChatActions: true, canDeleteChat: true });

    expect(await screen.findByText('Share this chat')).toBeTruthy();
    expect(screen.getByText('Clear messages')).toBeTruthy();
    expect(screen.getByText('Delete this chat')).toBeTruthy();
  });

  it('never offers to delete the Zoop chat', async () => {
    await renderMenu({ showChatActions: true, canDeleteChat: false });

    expect(await screen.findByText('Clear messages')).toBeTruthy();
    expect(screen.queryByText('Delete this chat')).toBeNull();
  });
});
