// Phase 4: Forums UI (best-effort with defensive DB reads)
const CommunityForums = (() => {
  const categoriesFallback = [
    'Get Help',
    'Projects Showcase',
    'Code Challenges',
    'Community Hangout',
    'Ideas & Feedback',
  ];

  async function fetchCategories() {
    try {
      const { data } = await supabase.from('forums').select('*');
      if (data?.length) return data;
    } catch (e) {
      // ignore
    }
    return categoriesFallback.map((name, i) => ({ id: String(i + 1), name, category: name }));
  }

  async function fetchRecentPosts(forumId) {
    try {
      const { data: posts } = await supabase
        .from('forum_posts')
        .select('id,title,content,user_id,created_at')
        .eq('forum_id', forumId)
        .order('created_at', { ascending: false })
        .limit(10);
      return posts || [];
    } catch {
      return [];
    }
  }

  async function fetchProfileByIds(ids) {
    if (!ids?.length) return {};
    try {
      const { data } = await supabase.from('profiles').select('id,display_name,email').in('id', ids);
      const byId = {};
      (data || []).forEach((p) => (byId[p.id] = p));
      return byId;
    } catch {
      return {};
    }
  }

  async function fetchUpvoteCountForPosts(postIds) {
    if (!postIds?.length) return {};
    try {
      const { data } = await supabase.from('post_upvotes').select('post_id').in('post_id', postIds);
      const counts = {};
      (data || []).forEach((r) => {
        counts[String(r.post_id)] = (counts[String(r.post_id)] || 0) + 1;
      });
      return counts;
    } catch {
      return {};
    }
  }

  async function userHasUpvoted(postId, userId) {
    try {
      const { data } = await supabase
        .from('post_upvotes')
        .select('id')
        .eq('post_id', postId)
        .eq('user_id', userId)
        .maybeSingle();
      return !!data;
    } catch {
      return false;
    }
  }

  async function toggleUpvote(postId, userId) {
    const has = await userHasUpvoted(postId, userId);
    if (has) {
      // delete assumes there is an `id` PK or can delete by constraints
      await supabase.from('post_upvotes').delete().eq('post_id', postId).eq('user_id', userId);
    } else {
      await supabase.from('post_upvotes').insert([{ post_id: postId, user_id: userId }]);
    }
  }

  async function fetchComments(postId) {
    try {
      const { data } = await supabase
        .from('post_comments')
        .select('id,content,user_id,created_at')
        .eq('post_id', postId)
        .order('created_at', { ascending: true });
      return data || [];
    } catch {
      return [];
    }
  }

  async function createPost({ forumId, title, content, isHint }) {
    const user = Auth.currentUser();
    if (!user) throw new Error('Log in first.');
    const payload = { forum_id: forumId, user_id: user.id, title, content };
    // best-effort hint-only enforcement column if it exists
    if (typeof isHint === 'boolean') payload.is_hint = isHint;
    await supabase.from('forum_posts').insert([payload]);
  }

  async function createComment({ postId, content }) {
    const user = Auth.currentUser();
    if (!user) throw new Error('Log in first.');
    await supabase.from('post_comments').insert([{ post_id: postId, user_id: user.id, content }]);
  }

  async function render(container) {
    const user = Auth.currentUser ? Auth.currentUser() : Auth.currentUser?.();
    container.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">Loading forums...</div>';
    if (!supabase?.from) {
      container.innerHTML = '<div class="text-red-600 text-sm">Supabase not configured.</div>';
      return;
    }

    const categories = await fetchCategories();
    const defaultForum = categories[0]?.id;

    const html = `
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-3">
          <div>
            <h3 class="text-lg font-bold">Forums</h3>
            <div class="text-sm text-[var(--text-secondary)] mt-1">Ask, share projects, and upvote helpful posts.</div>
          </div>
        </div>

        <div class="flex flex-col sm:flex-row gap-3">
          <div class="flex-1">
            <div class="text-sm text-[var(--text-secondary)] mb-1">Category</div>
            <select id="forums-category-select" class="border border-[var(--border)] rounded p-2 w-full bg-transparent">
              ${categories.map((c) => `<option value="${c.id}">${c.name || c.category || c.title || c.id}</option>`).join('')}
            </select>
          </div>
          <div class="flex-1">
            <div class="text-sm text-[var(--text-secondary)] mb-1">Create a post</div>
            <div class="border border-[var(--border)] rounded p-3 space-y-2 bg-[var(--bg-secondary)]">
              <input id="new-post-title" placeholder="Title" class="w-full border border-[var(--border)] rounded p-2 bg-transparent" />
              <textarea id="new-post-content" rows="3" placeholder="Content" class="w-full border border-[var(--border)] rounded p-2 bg-transparent"></textarea>
              <label class="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                <input id="new-post-hint-only" type="checkbox" class="w-4 h-4" />
                I am giving a hint, not a full answer
              </label>
              <button id="new-post-submit" class="bg-[var(--accent)] text-white px-4 py-2 rounded w-full">Post</button>
            </div>
          </div>
        </div>

        <div class="border border-[var(--border)] rounded p-3 bg-[var(--bg-secondary)]">
          <div class="font-semibold mb-2">Recent posts</div>
          <div id="forums-posts" class="space-y-3"></div>
        </div>
      </div>
    `;
    container.innerHTML = html;

    const categorySelect = document.getElementById('forums-category-select');
    const postsEl = document.getElementById('forums-posts');

    const renderPosts = async () => {
      const forumId = categorySelect.value || defaultForum;
      const posts = await fetchRecentPosts(forumId);
      const authorIds = Array.from(new Set((posts || []).map((p) => p.user_id).filter(Boolean)));
      const profileById = await fetchProfileByIds(authorIds);
      const postIds = (posts || []).map((p) => p.id).filter(Boolean);
      const upvoteCounts = await fetchUpvoteCountForPosts(postIds);

      postsEl.innerHTML =
        (posts || [])
          .map((p) => {
            const author = profileById[p.user_id] || {};
            const up = upvoteCounts[String(p.id)] || 0;
            return `
              <div class="border border-[var(--border)] rounded p-3 bg-white/5">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <div class="font-semibold">${p.title}</div>
                    <div class="text-xs text-[var(--text-secondary)] mt-1">
                      By ${author.display_name || author.email || 'User'} • ${p.created_at ? new Date(p.created_at).toLocaleDateString() : ''}
                    </div>
                  </div>
                  <div class="text-xs text-[var(--text-secondary)]">
                    <span>${up}</span> 👍
                  </div>
                </div>
                <div class="text-sm mt-2 whitespace-pre-wrap text-[var(--text-primary)]">${p.content}</div>
                <div class="mt-3 flex flex-wrap gap-2">
                  <button class="forum-upvote-btn border border-[var(--border)] text-[var(--text-secondary)] px-3 py-1 rounded text-xs" data-post-id="${p.id}" data-post-owner-id="${p.user_id}">
                    Upvote
                  </button>
                  <button class="forum-comment-toggle border border-[var(--border)] text-[var(--text-secondary)] px-3 py-1 rounded text-xs" data-post-id="${p.id}">
                    Comment
                  </button>
                </div>
                <div class="mt-3 hidden forum-comments" data-post-id="${p.id}"></div>
              </div>
            `;
          })
          .join('') || '<div class="text-sm text-[var(--text-secondary)]">No posts yet.</div>';

      // Upvote handlers
      postsEl.querySelectorAll('.forum-upvote-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const me = Auth.currentUser();
            if (!me) return UI.showNotification('Log in to upvote.', 'info');
            await toggleUpvote(btn.dataset.postId, me.id);
            UI.showNotification('Upvote updated.', 'success');
            // award helper badge for post owner (best-effort)
            try {
              const ownerId = btn.dataset.postOwnerId;
              if (window.Gamification?.maybeAwardHelperBadgeForPostOwner) {
                await window.Gamification.maybeAwardHelperBadgeForPostOwner({ postOwnerId: ownerId });
              }
            } catch {
              // ignore
            }
            await renderPosts();
          } catch (e) {
            UI.showNotification(e.message || 'Could not upvote', 'error');
          }
        });
      });

      // Comment handlers (lazy load)
      postsEl.querySelectorAll('.forum-comment-toggle').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const postId = btn.dataset.postId;
          const wrap = postsEl.querySelector(`.forum-comments[data-post-id="${postId}"]`);
          if (!wrap) return;
          const open = wrap.classList.toggle('hidden');
          if (!open) return;
          // Load comments
          const comments = await fetchComments(postId);
          const authorIds = Array.from(new Set((comments || []).map((c) => c.user_id).filter(Boolean)));
          const profileById2 = await fetchProfileByIds(authorIds);
          wrap.innerHTML = `
            <div class="space-y-2">
              <div class="text-sm font-semibold">Comments</div>
              <div class="space-y-2">
                ${(comments || []).map((c) => {
                  const a = profileById2[c.user_id] || {};
                  return `<div class="border border-[var(--border)] rounded p-2 text-sm"><div class="text-xs text-[var(--text-secondary)]">${a.display_name || a.email || 'User'}</div>${c.content}</div>`;
                }).join('')}
              </div>
              <div class="space-y-2">
                <textarea rows="2" class="border border-[var(--border)] rounded p-2 bg-transparent w-full" id="comment-input-${postId}" placeholder="Write a comment..."></textarea>
                <button class="forum-comment-submit bg-[var(--accent)] text-white px-4 py-2 rounded w-full" data-post-id="${postId}">Send</button>
              </div>
            </div>
          `;
          wrap.querySelectorAll('.forum-comment-submit').forEach((cbtn) => {
            cbtn.addEventListener('click', async () => {
              try {
                const me = Auth.currentUser();
                if (!me) return UI.showNotification('Log in to comment.', 'info');
                const input = document.getElementById(`comment-input-${postId}`);
                const content = input?.value || '';
                if (!content.trim()) return UI.showNotification('Write a comment first.', 'info');
                await createComment({ postId, content });
                UI.showNotification('Comment added.', 'success');
                await renderPosts();
              } catch (e) {
                UI.showNotification(e.message || 'Could not add comment', 'error');
              }
            });
          });
        });
      });
    };

    categorySelect.addEventListener('change', renderPosts);
    void renderPosts();

    // New post handler
    document.getElementById('new-post-submit')?.addEventListener('click', async () => {
      try {
        const forumId = categorySelect.value || defaultForum;
        const title = document.getElementById('new-post-title')?.value || '';
        const content = document.getElementById('new-post-content')?.value || '';
        const isHintOnly = document.getElementById('new-post-hint-only')?.checked || false;
        if (!title.trim()) return UI.showNotification('Enter a title.', 'info');
        if (!content.trim()) return UI.showNotification('Enter content.', 'info');
        const categoryName = categories.find((c) => String(c.id) === String(forumId))?.name || '';
        // "Get Help" hint-only enforcement (best-effort)
        if (String(categoryName).toLowerCase().includes('help') && !isHintOnly) {
          return UI.showNotification('In Get Help, please provide a hint-only answer.', 'info');
        }
        await createPost({ forumId, title: title.trim(), content: content.trim(), isHint: isHintOnly });
        UI.showNotification('Post created!', 'success');
        document.getElementById('new-post-title').value = '';
        document.getElementById('new-post-content').value = '';
        await renderPosts();
      } catch (e) {
        UI.showNotification(e.message || 'Could not create post', 'error');
      }
    });
  }

  return { render };
})();

window.CommunityForums = CommunityForums;

