// Phase 4: Friends system UI (basic) + realtime online presence (global channel).
const CommunityFriends = (() => {
  const presenceChannelName = 'presence:friends-lobby';
  let presenceChannel = null;
  const onlineSet = new Set();

  function getUserId() {
    return Auth?.currentUser?.()?.id || Auth?.currentUser?.id || localStorage.getItem('userId');
  }

  function decodeName(p) {
    return p?.display_name || p?.email || p?.name || p?.username || 'Friend';
  }

  async function initPresence() {
    if (presenceChannel) return;
    const user = Auth.currentUser();
    if (!user) return;

    try {
      presenceChannel = supabase.channel(presenceChannelName, {
        config: { presence: { key: user.id } },
      });

      presenceChannel.on('presence', { event: 'sync' }, () => {
        const state = presenceChannel.presenceState();
        onlineSet.clear();
        for (const [_key, entries] of Object.entries(state || {})) {
          for (const e of entries || []) {
            if (e?.user_id) onlineSet.add(String(e.user_id));
          }
        }
        // Update UI if present
        document.querySelectorAll('[data-friend-card]').forEach((card) => {
          const fid = card.getAttribute('data-friend-card');
          const statusEl = card.querySelector('[data-online-status]');
          if (!statusEl || !fid) return;
          statusEl.innerText = onlineSet.has(String(fid)) ? 'Online' : 'Offline';
        });
      });

      await presenceChannel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({ user_id: user.id, at: new Date().toISOString() });
        }
      });
    } catch (e) {
      console.error('Friends presence init failed', e);
    }
  }

  async function fetchAcceptedFriends(userId) {
    // Best-effort: query both directions.
    const [a, b] = await Promise.allSettled([
      supabase.from('friends').select('friend_id').eq('user_id', userId).eq('status', 'accepted'),
      supabase.from('friends').select('user_id as friend_id').eq('friend_id', userId).eq('status', 'accepted'),
    ]);
    const rows = [];
    if (a.status === 'fulfilled' && a.value?.data) rows.push(...a.value.data);
    if (b.status === 'fulfilled' && b.value?.data) rows.push(...b.value.data);
    return rows.map((r) => r.friend_id).filter(Boolean);
  }

  async function fetchProfilesByIds(ids) {
    if (!ids.length) return [];
    const { data } = await supabase.from('profiles').select('id, email, display_name').in('id', ids);
    return data || [];
  }

  async function fetchIncomingRequests(userId) {
    // Incoming: friend_id == current user, status pending
    const { data } = await supabase
      .from('friends')
      .select('id, user_id, profiles:users!user_id(email, display_name)')
      .eq('friend_id', userId)
      .eq('status', 'pending');
    return data || [];
  }

  async function render(container) {
    const user = Auth.currentUser();
    if (!user) {
      container.innerHTML =
        '<div class="bg-[var(--bg-secondary)] rounded-lg p-6 shadow text-center"><p class="text-[var(--text-secondary)]">Log in to use Friends.</p></div>';
      return;
    }

    container.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h3 class="text-lg font-bold">Friends</h3>
            <div class="text-sm text-[var(--text-secondary)] mt-1">Add friends, accept requests, and see online status.</div>
          </div>
        </div>

        <div class="border border-[var(--border)] rounded p-4 space-y-3">
          <div class="text-sm font-semibold">Add a friend</div>
          <div class="flex gap-2 flex-wrap">
            <input id="friend-email-input" type="email" placeholder="Friend email" class="flex-1 min-w-[220px] border border-[var(--border)] rounded px-3 py-2 bg-transparent" />
            <button id="friend-add-btn" class="bg-[var(--accent)] text-white px-4 py-2 rounded">Add Friend</button>
          </div>
          <div class="text-xs text-[var(--text-secondary)]">Searches profiles by email.</div>
        </div>

        <div class="border border-[var(--border)] rounded p-4 space-y-3">
          <div class="text-sm font-semibold">Incoming requests</div>
          <div id="incoming-requests" class="space-y-2"></div>
        </div>

        <div class="border border-[var(--border)] rounded p-4 space-y-3">
          <div class="text-sm font-semibold">Your friends</div>
          <div id="friends-list" class="space-y-2"></div>
        </div>
      </div>
    `;

    await initPresence();

    const [incoming, friendIds] = await Promise.allSettled([
      fetchIncomingRequests(user.id),
      fetchAcceptedFriends(user.id),
    ]);

    const incomingRows = incoming.status === 'fulfilled' ? incoming.value : [];
    const ids = friendIds.status === 'fulfilled' ? friendIds.value : [];
    const profiles = await fetchProfilesByIds(ids);
    const profileById = {};
    profiles.forEach((p) => (profileById[p.id] = p));

    const incomingEl = document.getElementById('incoming-requests');
    if (incomingEl) {
      if (!incomingRows?.length) {
        incomingEl.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">No incoming requests.</div>';
      } else {
        incomingEl.innerHTML = incomingRows
          .map((r) => {
            const sender = profileById[r.user_id] || {};
            const name = decodeName(sender);
            return `
              <div class="flex items-center justify-between gap-2 border border-[var(--border)] rounded p-3">
                <div>
                  <div class="font-semibold text-sm">${name}</div>
                  <div class="text-xs text-[var(--text-secondary)]">Pending</div>
                </div>
                <div class="flex gap-2">
                  <button class="friend-accept-btn border border-[var(--border)] text-[var(--text-secondary)] px-3 py-1 rounded text-xs" data-req-id="${r.id}">Accept</button>
                  <button class="friend-reject-btn border border-[var(--border)] text-[var(--text-secondary)] px-3 py-1 rounded text-xs" data-req-id="${r.id}">Reject</button>
                </div>
              </div>
            `;
          })
          .join('');
      }
    }

    const friendsEl = document.getElementById('friends-list');
    if (friendsEl) {
      friendsEl.innerHTML = (ids || [])
        .map((fid) => {
          const p = profileById[fid] || {};
          const name = decodeName(p);
          const online = onlineSet.has(String(fid)) ? 'Online' : 'Offline';
          return `
            <div class="flex items-center justify-between gap-2 border border-[var(--border)] rounded p-3" data-friend-card="${fid}">
              <div>
                <div class="font-semibold text-sm">${name}</div>
                <div class="text-xs text-[var(--text-secondary)]" data-online-status>${online}</div>
              </div>
              <div class="text-xs text-[var(--text-secondary)]">${p.email || ''}</div>
            </div>
          `;
        })
        .join('');
    }

    incomingEl?.querySelectorAll('.friend-accept-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const reqId = btn.getAttribute('data-req-id');
        try {
          const { error } = await supabase.from('friends').update({ status: 'accepted' }).eq('id', reqId);
          if (error) throw error;
          UI.showNotification('Friend request accepted.', 'success');
          void render(container);
        } catch (e) {
          UI.showNotification(e.message || 'Could not accept request', 'error');
        }
      });
    });
    incomingEl?.querySelectorAll('.friend-reject-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const reqId = btn.getAttribute('data-req-id');
        try {
          const { error } = await supabase.from('friends').update({ status: 'rejected' }).eq('id', reqId);
          if (error) throw error;
          UI.showNotification('Friend request rejected.', 'info');
          void render(container);
        } catch (e) {
          UI.showNotification(e.message || 'Could not reject request', 'error');
        }
      });
    });

    document.getElementById('friend-add-btn')?.addEventListener('click', async () => {
      const email = document.getElementById('friend-email-input')?.value?.trim();
      if (!email) return UI.showNotification('Enter an email first.', 'info');
      try {
        const { data: prof } = await supabase.from('profiles').select('id').eq('email', email).maybeSingle();
        if (!prof?.id) return UI.showNotification('No profile found with that email.', 'error');
        await supabase.from('friends').insert([{ user_id: user.id, friend_id: prof.id, status: 'pending' }]);
        UI.showNotification('Friend request sent.', 'success');
        void render(container);
      } catch (e) {
        UI.showNotification(e.message || 'Could not send request.', 'error');
      }
    });
  }

  return { render };
})();

window.CommunityFriends = CommunityFriends;

