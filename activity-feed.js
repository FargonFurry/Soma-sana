// Phase 4: Activity feed UI (best-effort)
const CommunityActivity = (() => {
  async function fetchFeedItems(userId) {
    try {
      const { data } = await supabase
        .from('activity_feed')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(30);
      return data || [];
    } catch {
      return [];
    }
  }

  async function fetchLikeExists(feedId, userId) {
    try {
      const { data } = await supabase
        .from('feed_likes')
        .select('id')
        .eq('feed_id', feedId)
        .eq('user_id', userId)
        .maybeSingle();
      return !!data;
    } catch {
      return false;
    }
  }

  async function fetchLikeCount(feedIds) {
    if (!feedIds?.length) return {};
    try {
      const { data } = await supabase
        .from('feed_likes')
        .select('feed_id')
        .in('feed_id', feedIds);
      const counts = {};
      (data || []).forEach((r) => {
        const id = String(r.feed_id);
        counts[id] = (counts[id] || 0) + 1;
      });
      return counts;
    } catch {
      return {};
    }
  }

  async function toggleLike(feedId, userId) {
    const has = await fetchLikeExists(feedId, userId);
    if (has) {
      await supabase.from('feed_likes').delete().eq('feed_id', feedId).eq('user_id', userId);
    } else {
      await supabase.from('feed_likes').insert([{ feed_id: feedId, user_id: userId }]);
    }
  }

  async function render(container) {
    const user = Auth.currentUser();
    if (!user) {
      container.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">Log in to view activity.</div>';
      return;
    }

    container.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">Loading activity...</div>';

    const items = await fetchFeedItems(user.id);
    const ids = items.map((i) => i.id).filter(Boolean);
    const likeCounts = await fetchLikeCount(ids);

    container.innerHTML = `
      <div class="space-y-3">
        <h3 class="text-lg font-bold">Activity Feed</h3>
        <div class="text-sm text-[var(--text-secondary)]">Paper completions and other social actions.</div>

        <div class="space-y-3">
          ${(items || [])
            .map((it) => {
              const title = it.type || 'activity';
              const meta = it.metadata_json || it.metadata || '';
              const liked = '';
              const count = likeCounts[String(it.id)] || 0;
              return `
                <div class="border border-[var(--border)] rounded p-3 bg-[var(--bg-secondary)]">
                  <div class="flex items-start justify-between gap-2">
                    <div>
                      <div class="font-semibold text-sm">${title}</div>
                      <div class="text-xs text-[var(--text-secondary)] mt-1">${it.created_at ? new Date(it.created_at).toLocaleString() : ''}</div>
                      ${meta ? `<div class="text-sm mt-2 text-[var(--text-secondary)] whitespace-pre-wrap">${typeof meta === 'string' ? meta : JSON.stringify(meta)}</div>` : ''}
                    </div>
                    <button class="feed-like-btn border border-[var(--border)] text-[var(--text-secondary)] px-3 py-1 rounded text-xs" data-feed-id="${it.id}">
                      👍 ${count}
                    </button>
                  </div>
                </div>
              `;
            })
            .join('') || '<div class="text-sm text-[var(--text-secondary)]">No activity yet.</div>'}
        </div>
      </div>
    `;

    container.querySelectorAll('.feed-like-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await toggleLike(btn.dataset.feedId, user.id);
          UI.showNotification('Like updated', 'success');
          void render(container);
        } catch (e) {
          UI.showNotification(e.message || 'Could not update like', 'error');
        }
      });
    });
  }

  return { render };
})();

window.CommunityActivity = CommunityActivity;

