// Phase 4: Direct messaging UI (best-effort)
const CommunityMessages = (() => {
  async function fetchAcceptedFriendIds(userId) {
    const { data } = await supabase
      .from('friends')
      .select('friend_id')
      .eq('user_id', userId)
      .eq('status', 'accepted');
    const ids = (data || []).map((r) => r.friend_id).filter(Boolean);
    return ids;
  }

  async function fetchProfilesByIds(ids) {
    if (!ids.length) return [];
    const { data } = await supabase.from('profiles').select('id, email, display_name').in('id', ids);
    return data || [];
  }

  async function fetchConversationMessages(userId, otherUserId) {
    const nowIso = new Date().toISOString();
    try {
      const { data } = await supabase
        .from('messages')
        .select('*')
        .or(`from_user.eq.${userId},to_user.eq.${userId}`)
        .eq('expires_at', undefined);
      // Above may not work depending on schema; fallback below:
      void data;
    } catch {
      // ignore
    }

    const { data } = await supabase
      .from('messages')
      .select('*')
      .or(`from_user.eq.${userId},to_user.eq.${userId}`)
      .eq('expires_at', null); // best-effort
    void nowIso;
    // fallback: use existing social logic if available
    if (window.Social?.getMessagesWith) {
      const msgs = await window.Social.getMessagesWith(otherUserId);
      return (msgs || []).filter((m) => !m.expires_at || m.expires_at > new Date().toISOString());
    }
    return [];
  }

  async function render(container) {
    const user = Auth.currentUser();
    if (!user) {
      container.innerHTML =
        '<div class="text-sm text-[var(--text-secondary)]">Log in to use Messages.</div>';
      return;
    }

    container.innerHTML = `
      <div class="space-y-4">
        <h3 class="text-lg font-bold">Messages</h3>
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div class="lg:col-span-1 border border-[var(--border)] rounded p-3">
            <div class="text-sm font-semibold mb-2">Conversations</div>
            <select id="message-convo-select" class="w-full border border-[var(--border)] rounded p-2 bg-transparent"></select>
            <div id="message-convo-meta" class="text-xs text-[var(--text-secondary)] mt-2"></div>
          </div>
          <div class="lg:col-span-2 border border-[var(--border)] rounded p-3">
            <div id="messages-list" class="space-y-2 max-h-72 overflow-y-auto"></div>
            <div class="mt-3 space-y-2">
              <textarea id="message-input" rows="2" placeholder="Type a message..." class="w-full border border-[var(--border)] rounded p-2 bg-transparent"></textarea>
              <input id="message-file-input" type="file" class="w-full" />
              <button id="message-send-btn" class="bg-[var(--accent)] text-white px-4 py-2 rounded w-full">Send</button>
            </div>
          </div>
        </div>
      </div>
    `;

    if (!window.Social?.getFriends || !window.Social?.sendMessage) {
      container.innerHTML = '<div class="text-red-600 text-sm">Messaging APIs not available.</div>';
      return;
    }

    // Friends
    let friends = [];
    try {
      friends = await window.Social.getFriends();
    } catch {
      friends = [];
    }

    const select = document.getElementById('message-convo-select');
    if (!friends?.length) {
      select.innerHTML = `<option value="">No friends yet</option>`;
    } else {
      select.innerHTML = friends
        .map((f) => {
          const fid = f.friend_id || f.id || f.user_id || f.friendId;
          const name = f.users?.display_name || f.users?.email || f.display_name || 'Friend';
          return `<option value="${fid}">${name}</option>`;
        })
        .join('');
    }

    const convoId = () => select.value;

    async function loadConversation() {
      const otherId = convoId();
      const list = document.getElementById('messages-list');
      list.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">Loading...</div>';
      if (!otherId) {
        list.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">Select a conversation.</div>';
        return;
      }
      try {
        const msgs = await window.Social.getMessagesWith(otherId);
        list.innerHTML = (msgs || [])
          .map((m) => {
            const mine = String(m.from_user) === String(user.id);
            const content = m.content || '';
            const file = m.file_url ? `<div class="text-xs mt-1">Attachment: ${m.file_url}</div>` : '';
            return `
              <div class="${mine ? 'text-right' : ''}">
                <div class="inline-block max-w-[85%] border border-[var(--border)] rounded p-2 bg-[var(--bg-secondary)]">
                  <div class="text-sm whitespace-pre-wrap">${content}</div>
                  ${file}
                </div>
              </div>
            `;
          })
          .join('');
      } catch (e) {
        list.innerHTML = '<div class="text-red-600 text-sm">Could not load messages.</div>';
      }
    }

    select.addEventListener('change', loadConversation);
    await loadConversation();

    document.getElementById('message-send-btn')?.addEventListener('click', async () => {
      const otherId = convoId();
      if (!otherId) return UI.showNotification('Select a friend first.', 'info');
      const text = document.getElementById('message-input')?.value || '';
      if (!text.trim() && !document.getElementById('message-file-input')?.files?.length) {
        return UI.showNotification('Write a message or attach a file.', 'info');
      }
      const file = document.getElementById('message-file-input')?.files?.[0] || null;
      if (file && file.size > 5 * 1024 * 1024) {
        return UI.showNotification('File too large (max 5MB).', 'error');
      }

      try {
        await window.Social.sendMessage(otherId, text.trim(), file);
        document.getElementById('message-input').value = '';
        document.getElementById('message-file-input').value = '';
        UI.showNotification('Message sent', 'success');
        await loadConversation();
      } catch (e) {
        UI.showNotification(e.message || 'Could not send message', 'error');
      }
    });
  }

  return { render };
})();

window.CommunityMessages = CommunityMessages;

