// Phase 4: Chapters & Events UI (best-effort)
const CommunityChapters = (() => {
  async function fetchMyChapters(userId) {
    try {
      const { data } = await supabase
        .from('chapter_members')
        // Supabase join (via foreign key) to pull chapter rows for each membership.
        .select('chapter_id, chapters(*)')
        .eq('user_id', userId);
      return (data || []).map((r) => r.chapters);
    } catch {
      return [];
    }
  }

  async function fetchChapterById(chapterId) {
    const { data } = await supabase.from('chapters').select('*').eq('id', chapterId).maybeSingle();
    return data || null;
  }

  async function fetchEventsForChapters(chapterIds) {
    if (!chapterIds?.length) return [];
    try {
      const { data } = await supabase
        .from('events')
        .select('*')
        .in('chapter_id', chapterIds)
        .order('start_time', { ascending: true });
      return data || [];
    } catch {
      return [];
    }
  }

  async function hasJoinedChapter(chapterId, userId) {
    try {
      const { data } = await supabase
        .from('chapter_members')
        .select('id')
        .eq('chapter_id', chapterId)
        .eq('user_id', userId)
        .maybeSingle();
      return !!data;
    } catch {
      return false;
    }
  }

  async function isChapterLeader(chapterId, userId) {
    try {
      const { data } = await supabase.from('chapters').select('creator_id').eq('id', chapterId).maybeSingle();
      return String(data?.creator_id) === String(userId);
    } catch {
      return false;
    }
  }

  async function upsertRSVP(eventId, userId, status = 'going') {
    try {
      const { data } = await supabase.from('event_rsvp').select('id').eq('event_id', eventId).eq('user_id', userId).maybeSingle();
      if (data?.id) {
        await supabase.from('event_rsvp').update({ status }).eq('id', data.id);
      } else {
        await supabase.from('event_rsvp').insert([{ event_id: eventId, user_id: userId, status }]);
      }
    } catch (e) {
      // ignore
    }
  }

  async function render(container) {
    const user = Auth.currentUser();
    if (!user) {
      container.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">Log in to use Chapters & Events.</div>';
      return;
    }

    container.innerHTML = `
      <div class="space-y-4">
        <h3 class="text-lg font-bold">Chapters & Events</h3>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div class="lg:col-span-1 border border-[var(--border)] rounded p-3 space-y-3">
            <div class="font-semibold">Create chapter</div>
            <input id="chapter-name" placeholder="Chapter name" class="w-full border border-[var(--border)] rounded p-2 bg-transparent" />
            <textarea id="chapter-description" rows="3" placeholder="Description" class="w-full border border-[var(--border)] rounded p-2 bg-transparent"></textarea>
            <input id="chapter-location" placeholder="Location (optional)" class="w-full border border-[var(--border)] rounded p-2 bg-transparent" />
            <button id="chapter-create-btn" class="bg-[var(--accent)] text-white px-4 py-2 rounded w-full">Create</button>

            <div class="pt-2">
              <div class="text-sm font-semibold">Join by chapter id</div>
              <input id="chapter-join-id" placeholder="Chapter ID" class="w-full border border-[var(--border)] rounded p-2 bg-transparent mt-2" />
              <button id="chapter-join-btn" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded w-full mt-2">Join</button>
            </div>
          </div>

          <div class="lg:col-span-2 space-y-3">
            <div class="border border-[var(--border)] rounded p-3">
              <div class="font-semibold mb-2">Your chapters</div>
              <div id="chapters-list" class="space-y-2"></div>
            </div>
            <div class="border border-[var(--border)] rounded p-3">
              <div class="font-semibold mb-2">Events</div>
              <div id="events-list" class="space-y-2"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    async function refresh() {
      const myChapters = await fetchMyChapters(user.id);
      const chaptersList = document.getElementById('chapters-list');
      if (!chaptersList) return;
      if (!myChapters?.length) {
        chaptersList.innerHTML = '<div class="text-sm text-[var(--text-secondary)]">No chapters joined yet.</div>';
      } else {
        chaptersList.innerHTML = myChapters
          .map((c) => `
            <div class="border border-[var(--border)] rounded p-3">
              <div class="font-semibold">${c.name}</div>
              <div class="text-xs text-[var(--text-secondary)] mt-1">${c.location || ''}</div>
              <div class="text-sm text-[var(--text-secondary)] mt-2">${c.description || ''}</div>
              <div class="text-xs text-[var(--text-secondary)] mt-2">ID: ${c.id}</div>
            </div>
          `)
          .join('');
      }

      const chapterIds = (myChapters || []).map((c) => c.id);
      const events = await fetchEventsForChapters(chapterIds);
      const eventsList = document.getElementById('events-list');
      eventsList.innerHTML = (events || []).map((ev) => {
        const leader = c => c ? String(c.creator_id) === String(user.id) : false;
        const isLeader = false;
        const start = ev.start_time ? new Date(ev.start_time).toLocaleString() : '';
        return `
          <div class="border border-[var(--border)] rounded p-3">
            <div class="flex items-start justify-between gap-3">
              <div>
                <div class="font-semibold">${ev.title}</div>
                <div class="text-xs text-[var(--text-secondary)] mt-1">${start} • ${ev.event_type || 'study session'}</div>
                <div class="text-sm text-[var(--text-secondary)] mt-2">${ev.description || ''}</div>
              </div>
              <button class="rsvp-btn border border-[var(--border)] text-[var(--text-secondary)] px-3 py-1 rounded text-xs" data-event-id="${ev.id}">
                RSVP
              </button>
            </div>
          </div>
        `;
      }).join('') || '<div class="text-sm text-[var(--text-secondary)]">No upcoming events.</div>';

      eventsList.querySelectorAll('.rsvp-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const eventId = btn.getAttribute('data-event-id');
          await upsertRSVP(eventId, user.id, 'going');
          UI.showNotification('RSVP saved.', 'success');
        });
      });
    }

    await refresh();

    document.getElementById('chapter-create-btn')?.addEventListener('click', async () => {
      const name = document.getElementById('chapter-name')?.value?.trim();
      const description = document.getElementById('chapter-description')?.value?.trim();
      const location = document.getElementById('chapter-location')?.value?.trim() || null;
      if (!name) return UI.showNotification('Enter a chapter name.', 'info');
      try {
        const { data, error } = await supabase.from('chapters').insert([{ name, description, location, creator_id: user.id }]).select('*').maybeSingle();
        if (error) throw error;
        UI.showNotification('Chapter created.', 'success');
        await refresh();
      } catch (e) {
        UI.showNotification(e.message || 'Could not create chapter', 'error');
      }
    });

    document.getElementById('chapter-join-btn')?.addEventListener('click', async () => {
      const chapterId = document.getElementById('chapter-join-id')?.value?.trim();
      if (!chapterId) return UI.showNotification('Enter a chapter ID.', 'info');
      try {
        const already = await hasJoinedChapter(chapterId, user.id);
        if (!already) {
          await supabase.from('chapter_members').insert([{ chapter_id: chapterId, user_id: user.id }]);
        }
        UI.showNotification('Joined chapter.', 'success');
        await refresh();
      } catch (e) {
        UI.showNotification(e.message || 'Could not join chapter', 'error');
      }
    });
  }

  return { render };
})();

window.CommunityChapters = CommunityChapters;

