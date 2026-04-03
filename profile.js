// Profile & account management
const Profile = (() => {
  function safeParse(json, fallback) {
    try {
      return JSON.parse(json);
    } catch {
      return fallback;
    }
  }

  function profileFromLocal() {
    const p = localStorage.getItem('userProfile');
    return p ? safeParse(p, {}) : {};
  }

  function setLocalProfilePatch(patch) {
    try {
      const current = profileFromLocal();
      const next = { ...(current || {}), ...(patch || {}) };
      localStorage.setItem('userProfile', JSON.stringify(next));
    } catch {
      // ignore
    }
  }

  function renderBadgeGrid(badges = []) {
    const html = (badges || [])
      .map((b) => {
        return `
          <div class="border border-[var(--border)] rounded p-3 bg-[var(--bg-secondary)]">
            <div class="font-semibold">${b.name}</div>
            <div class="text-xs text-[var(--text-secondary)] mt-1">${b.description || ''}</div>
            <div class="text-xs text-[var(--text-secondary)] mt-2">Earned: ${b.earned_at ? new Date(b.earned_at).toLocaleDateString() : ''}</div>
          </div>
        `;
      })
      .join('');
    return html || '<div class="text-sm text-[var(--text-secondary)]">No badges yet.</div>';
  }

  async function fetchEarnedBadges(userId) {
    if (!APP_CONFIG?.features?.badges) return [];
    try {
      const { data } = await supabase
        .from('user_badges')
        .select('badge_id, earned_at')
        .eq('user_id', userId)
        .order('earned_at', { ascending: false });
      const earned = data || [];
      const def = APP_CONFIG.badges || [];
      const byId = {};
      def.forEach((b) => (byId[b.id] = b));
      return earned.map((e) => ({ ...(byId[e.badge_id] || { id: e.badge_id, name: e.badge_id }), earned_at: e.earned_at }));
    } catch {
      return [];
    }
  }

  async function renderHeatmap(userId) {
    if (!APP_CONFIG?.features?.heatmap) return '';
    // last 365 days: count performance + activity_feed per day
    const end = new Date();
    const start = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
    const dayKey = (d) => d.toISOString().slice(0, 10);
    const counts = {};

    try {
      const { data: perf } = await supabase
        .from('performance')
        .select('created_at')
        .eq('user_id', userId)
        .gte('created_at', start.toISOString())
        .lte('created_at', end.toISOString())
        .limit(1000);
      (perf || []).forEach((r) => {
        const k = dayKey(new Date(r.created_at));
        counts[k] = (counts[k] || 0) + 1;
      });
    } catch {
      // ignore
    }
    try {
      const { data: feed } = await supabase
        .from('activity_feed')
        .select('created_at')
        .eq('user_id', userId)
        .gte('created_at', start.toISOString())
        .lte('created_at', end.toISOString())
        .limit(1000);
      (feed || []).forEach((r) => {
        const k = dayKey(new Date(r.created_at));
        counts[k] = (counts[k] || 0) + 1;
      });
    } catch {
      // ignore
    }

    // Build weeks (Sunday start) like GitHub style (simple)
    const days = [];
    for (let i = 0; i < 365; i++) {
      const d = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
      days.push({ date: d, key: dayKey(d), count: counts[dayKey(d)] || 0 });
    }

    const colorClass = (c) => {
      if (c <= 0) return 'bg-gray-200 dark:bg-gray-700';
      if (c <= 1) return 'bg-green-200';
      if (c <= 3) return 'bg-green-300';
      if (c <= 6) return 'bg-green-400';
      return 'bg-green-500';
    };

    const squares = days
      .map((d) => {
        return `<div class="w-3 h-3 rounded ${colorClass(d.count)}" title="${d.key}: ${d.count}"></div>`;
      })
      .join('');

    return `
      <div class="border border-[var(--border)] rounded p-4 bg-[var(--bg-secondary)]">
        <div class="font-semibold">Study activity (last 365 days)</div>
        <div class="text-xs text-[var(--text-secondary)] mt-1">Counts include papers + activity feed events.</div>
        <div class="mt-3 grid grid-cols-[repeat(30,minmax(0,1fr))] gap-1">${squares}</div>
      </div>
    `;
  }

  async function render() {
    const container = document.getElementById('viewport-content');
    if (!container) return;

    const user = Auth.currentUser();
    if (!user) {
      container.innerHTML = '<div class="p-4 text-[var(--text-secondary)]">Log in to view your profile.</div>';
      return;
    }

    // fetch latest profile
    let profile = profileFromLocal();
    try {
      const { data } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (data) {
        profile = data;
        localStorage.setItem('userProfile', JSON.stringify(data));
      }
    } catch {
      // ignore
    }

    const earnedBadges = await fetchEarnedBadges(user.id);
    const heatmapHtml = await renderHeatmap(user.id);

    // Educator role (best-effort)
    let role = profile?.role || 'student';
    if (APP_CONFIG?.features?.educator) {
      try {
        const { data: roleRow } = await supabase.from('user_roles').select('*').eq('user_id', user.id).maybeSingle();
        if (roleRow?.role) role = roleRow.role;
      } catch {
        // ignore
      }
    }

    container.innerHTML = `
      <div class="space-y-6">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h2 class="text-xl font-bold">Profile</h2>
            <div class="text-sm text-[var(--text-secondary)] mt-1">Manage your account details and achievements.</div>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div class="lg:col-span-1 border border-[var(--border)] rounded p-4 bg-[var(--bg-secondary)] space-y-3">
            <div class="font-semibold">Avatar</div>
            <img id="profile-avatar-preview" class="w-20 h-20 rounded-full bg-gray-300 object-cover" src="${profile?.avatar_url || 'https://via.placeholder.com/80'}" alt="avatar">
            <input id="profile-avatar-file" type="file" accept="image/*" />
            <button id="profile-avatar-upload" class="bg-[var(--accent)] text-white px-4 py-2 rounded w-full">Upload avatar</button>
          </div>

          <div class="lg:col-span-2 space-y-4">
            <div class="border border-[var(--border)] rounded p-4 bg-[var(--bg-secondary)] space-y-3">
              <div class="font-semibold">Basic info</div>

              <label class="block text-sm text-[var(--text-secondary)]">Display name</label>
              <input id="profile-display-name" class="w-full border border-[var(--border)] rounded p-2 bg-transparent" value="${profile?.display_name || ''}" />

              <label class="block text-sm text-[var(--text-secondary)]">Username (unique)</label>
              <input id="profile-username" class="w-full border border-[var(--border)] rounded p-2 bg-transparent" value="${profile?.username || ''}" />

              <label class="block text-sm text-[var(--text-secondary)]">Email</label>
              <div class="flex gap-2">
                <input class="flex-1 border border-[var(--border)] rounded p-2 bg-transparent opacity-70" value="${user.email || profile?.email || ''}" readonly />
                <button id="profile-change-email" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded whitespace-nowrap">Change email</button>
              </div>

              <div class="flex gap-2">
                <button id="profile-save-basic" class="bg-[var(--accent)] text-white px-4 py-2 rounded flex-1">Save</button>
              </div>
            </div>

            <div class="border border-[var(--border)] rounded p-4 bg-[var(--bg-secondary)] space-y-3">
              <div class="font-semibold">Change password</div>
              <input id="profile-old-password" type="password" placeholder="Old password" class="w-full border border-[var(--border)] rounded p-2 bg-transparent" />
              <input id="profile-new-password" type="password" placeholder="New password" class="w-full border border-[var(--border)] rounded p-2 bg-transparent" />
              <input id="profile-new-password-confirm" type="password" placeholder="Confirm new password" class="w-full border border-[var(--border)] rounded p-2 bg-transparent" />
              <div id="profile-password-strength" class="text-xs text-[var(--text-secondary)]"></div>
              <button id="profile-save-password" class="bg-[var(--accent)] text-white px-4 py-2 rounded w-full">Update password</button>
            </div>

            <div class="border border-red-500/40 rounded p-4 bg-red-500/5 space-y-3">
              <div class="font-semibold text-red-700">Danger zone</div>
              <div class="text-sm text-[var(--text-secondary)]">Account deletion is a soft delete (sets deleted_at) and signs you out.</div>
              <button id="profile-delete-account" class="bg-red-600 text-white px-4 py-2 rounded w-full">Delete account</button>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="border border-[var(--border)] rounded p-4 bg-[var(--bg-secondary)]">
            <div class="font-semibold mb-3">Badges</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              ${renderBadgeGrid(earnedBadges)}
            </div>
          </div>
          <div class="space-y-4">
            ${heatmapHtml}
          </div>
        </div>

        ${
          APP_CONFIG?.features?.educator
            ? `
            <div class="border border-[var(--border)] rounded p-4 bg-[var(--bg-secondary)] space-y-3">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <div class="font-semibold">Educator</div>
                  <div class="text-sm text-[var(--text-secondary)] mt-1">Role: <span class="font-semibold">${role}</span></div>
                </div>
                <button id="become-tutor" class="border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Become tutor</button>
              </div>

              <div id="tutor-section" class="${role === 'tutor' || role === 'admin' ? '' : 'hidden'} space-y-4">
                <div class="border border-[var(--border)] rounded p-3">
                  <div class="font-semibold">Link a student</div>
                  <div class="text-sm text-[var(--text-secondary)] mt-1">Send a link request by student email.</div>
                  <div class="mt-2 flex gap-2">
                    <input id="link-student-email" class="flex-1 border border-[var(--border)] rounded p-2 bg-transparent" placeholder="student@email.com" />
                    <button id="send-link-request" class="bg-[var(--accent)] text-white px-4 py-2 rounded">Send</button>
                  </div>
                </div>

                <div class="border border-[var(--border)] rounded p-3">
                  <div class="font-semibold">Linked students</div>
                  <div id="linked-students" class="text-sm text-[var(--text-secondary)] mt-2">Loading...</div>
                </div>

                <div class="border border-[var(--border)] rounded p-3">
                  <div class="font-semibold">Intervention alerts</div>
                  <div id="intervention-alerts" class="text-sm text-[var(--text-secondary)] mt-2">Loading...</div>
                  <button id="scan-interventions" class="mt-3 border border-[var(--border)] text-[var(--text-secondary)] px-4 py-2 rounded">Scan this week</button>
                </div>
              </div>

              <div id="student-section" class="space-y-3">
                <div class="font-semibold">Link requests</div>
                <div id="incoming-link-requests" class="text-sm text-[var(--text-secondary)]">Loading...</div>
              </div>
            </div>
          `
            : ''
        }
      </div>
    `;

    UI.attachPasswordToggles?.(container);

    // avatar upload
    const fileInput = document.getElementById('profile-avatar-file');
    const preview = document.getElementById('profile-avatar-preview');
    fileInput?.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      try {
        const url = URL.createObjectURL(f);
        preview.src = url;
      } catch {
        // ignore
      }
    });

    document.getElementById('profile-avatar-upload')?.addEventListener('click', async () => {
      const f = fileInput?.files?.[0];
      if (!f) return UI.showNotification('Select an image first.', 'info');
      try {
        const bucket = 'avatars';
        const path = `${user.id}_${Date.now()}_${f.name}`;
        const { error: upErr } = await supabase.storage.from(bucket).upload(path, f, { upsert: true });
        if (upErr) throw upErr;
        const publicUrl = supabase.storage.from(bucket).getPublicUrl(path)?.data?.publicUrl;
        const { error } = await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', user.id);
        if (error) throw error;
        setLocalProfilePatch({ avatar_url: publicUrl });
        const headerAvatar = document.getElementById('user-avatar');
        if (headerAvatar) headerAvatar.src = publicUrl;
        UI.showNotification('Avatar updated.', 'success');
      } catch (e) {
        UI.showNotification(e.message || 'Avatar upload failed.', 'error');
      }
    });

    // basic save
    document.getElementById('profile-save-basic')?.addEventListener('click', async () => {
      try {
        const displayName = document.getElementById('profile-display-name')?.value || '';
        const username = document.getElementById('profile-username')?.value || '';
        const patch = { display_name: displayName.trim() || null, username: username.trim() || null };
        const { error } = await supabase.from('profiles').update(patch).eq('id', user.id);
        if (error) throw error;
        setLocalProfilePatch(patch);
        const nameEl = document.getElementById('user-name');
        if (nameEl) nameEl.innerText = patch.display_name || user.email || 'User';
        UI.showNotification('Profile saved.', 'success');
      } catch (e) {
        UI.showNotification(e.message || 'Could not save profile.', 'error');
      }
    });

    // change email
    document.getElementById('profile-change-email')?.addEventListener('click', async () => {
      const newEmail = prompt('Enter new email address:');
      if (!newEmail) return;
      try {
        const { error } = await supabase.auth.updateUser({ email: newEmail.trim() });
        if (error) throw error;
        UI.showNotification('Email change requested. Check your inbox to confirm.', 'success');
      } catch (e) {
        UI.showNotification(e.message || 'Could not request email change.', 'error');
      }
    });

    // password strength + change
    function passwordStrength(pw) {
      const v = String(pw || '');
      let score = 0;
      if (v.length >= 8) score += 1;
      if (/[A-Z]/.test(v)) score += 1;
      if (/[a-z]/.test(v)) score += 1;
      if (/\d/.test(v)) score += 1;
      if (/[^A-Za-z0-9]/.test(v)) score += 1;
      if (score <= 2) return { label: 'Weak', color: 'text-red-600' };
      if (score === 3) return { label: 'Medium', color: 'text-yellow-700' };
      return { label: 'Strong', color: 'text-green-700' };
    }

    const newPwEl = document.getElementById('profile-new-password');
    const strengthEl = document.getElementById('profile-password-strength');
    newPwEl?.addEventListener('input', () => {
      if (!APP_CONFIG?.features?.liveValidation) return;
      const s = passwordStrength(newPwEl.value);
      strengthEl.className = `text-xs ${s.color}`;
      strengthEl.textContent = `Strength: ${s.label}`;
    });

    document.getElementById('profile-save-password')?.addEventListener('click', async () => {
      try {
        const oldPw = document.getElementById('profile-old-password')?.value || '';
        const newPw = document.getElementById('profile-new-password')?.value || '';
        const confirmPw = document.getElementById('profile-new-password-confirm')?.value || '';
        if (!oldPw || !newPw) throw new Error('Enter old and new password.');
        if (newPw !== confirmPw) throw new Error('New passwords do not match.');

        // Re-auth using email/password
        const email = user.email;
        const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password: oldPw });
        if (signInErr) throw signInErr;
        const { error } = await supabase.auth.updateUser({ password: newPw });
        if (error) throw error;
        UI.showNotification('Password updated.', 'success');
        document.getElementById('profile-old-password').value = '';
        document.getElementById('profile-new-password').value = '';
        document.getElementById('profile-new-password-confirm').value = '';
      } catch (e) {
        UI.showNotification(e.message || 'Could not update password.', 'error');
      }
    });

    // account deletion (soft)
    document.getElementById('profile-delete-account')?.addEventListener('click', async () => {
      if (!confirm('Delete your account? You will be signed out.')) return;
      try {
        const { error } = await supabase.from('profiles').update({ deleted_at: new Date().toISOString() }).eq('id', user.id);
        if (error) throw error;
        UI.showNotification('Account deleted (soft). Signing out...', 'info');
        await supabase.auth.signOut();
      } catch (e) {
        UI.showNotification(e.message || 'Could not delete account.', 'error');
      }
    });

    // Educator wiring
    if (APP_CONFIG?.features?.educator) {
      document.getElementById('become-tutor')?.addEventListener('click', async () => {
        try {
          await supabase.from('user_roles').upsert([{ user_id: user.id, role: 'tutor' }]);
          UI.showNotification('Role updated to tutor.', 'success');
          void render();
        } catch (e) {
          UI.showNotification(e.message || 'Could not update role', 'error');
        }
      });

      async function loadIncomingRequests() {
        const wrap = document.getElementById('incoming-link-requests');
        if (!wrap) return;
        wrap.innerHTML = 'Loading...';
        try {
          const email = user.email || profile?.email;
          const { data } = await supabase
            .from('tutor_link_requests')
            .select('*')
            .eq('student_email', email)
            .eq('status', 'pending')
            .order('created_at', { ascending: false });
          const rows = data || [];
          if (!rows.length) {
            wrap.innerHTML = 'No requests.';
            return;
          }
          wrap.innerHTML = rows
            .map((r) => {
              return `
                <div class="border border-[var(--border)] rounded p-2 flex items-center justify-between gap-2">
                  <div class="text-sm">Tutor request from <span class="font-semibold">${r.tutor_id}</span></div>
                  <button class="accept-link border border-[var(--border)] px-3 py-2 rounded text-sm" data-req-id="${r.id}" data-tutor-id="${r.tutor_id}">Accept</button>
                </div>
              `;
            })
            .join('');
          wrap.querySelectorAll('.accept-link').forEach((btn) => {
            btn.addEventListener('click', async () => {
              try {
                const reqId = btn.dataset.reqId;
                const tutorId = btn.dataset.tutorId;
                await supabase.from('tutor_links').upsert([{ tutor_id: tutorId, student_id: user.id }]);
                await supabase
                  .from('tutor_link_requests')
                  .update({ status: 'accepted', responded_at: new Date().toISOString() })
                  .eq('id', reqId);
                UI.showNotification('Tutor link accepted.', 'success');
                await loadIncomingRequests();
              } catch (e) {
                UI.showNotification(e.message || 'Could not accept request', 'error');
              }
            });
          });
        } catch {
          wrap.innerHTML = 'Could not load requests.';
        }
      }

      async function loadLinkedStudents() {
        const wrap = document.getElementById('linked-students');
        if (!wrap) return;
        wrap.innerHTML = 'Loading...';
        try {
          const { data: links } = await supabase.from('tutor_links').select('student_id').eq('tutor_id', user.id);
          const ids = (links || []).map((l) => l.student_id).filter(Boolean);
          if (!ids.length) {
            wrap.innerHTML = 'No linked students.';
            return;
          }
          const { data: profiles } = await supabase.from('profiles').select('id, display_name, email').in('id', ids);
          wrap.innerHTML = (profiles || [])
            .map((p) => `<div class="border border-[var(--border)] rounded p-2">${p.display_name || p.email || p.id}</div>`)
            .join('');
        } catch {
          wrap.innerHTML = 'Could not load linked students.';
        }
      }

      async function loadAlerts() {
        const wrap = document.getElementById('intervention-alerts');
        if (!wrap) return;
        wrap.innerHTML = 'Loading...';
        try {
          const { data } = await supabase
            .from('intervention_alerts')
            .select('*')
            .eq('tutor_id', user.id)
            .order('created_at', { ascending: false })
            .limit(50);
          const rows = data || [];
          wrap.innerHTML =
            rows
              .map((r) => `<div class="border border-[var(--border)] rounded p-2 text-sm">Student ${r.student_id}: ${r.error_type} × ${r.count}</div>`)
              .join('') || 'No alerts.';
        } catch {
          wrap.innerHTML = 'Could not load alerts.';
        }
      }

      document.getElementById('send-link-request')?.addEventListener('click', async () => {
        try {
          const email = document.getElementById('link-student-email')?.value || '';
          if (!email.trim()) throw new Error('Enter a student email.');
          await supabase.from('tutor_link_requests').insert([{ tutor_id: user.id, student_email: email.trim(), status: 'pending' }]);
          UI.showNotification('Link request sent.', 'success');
        } catch (e) {
          UI.showNotification(e.message || 'Could not send request', 'error');
        }
      });

      document.getElementById('scan-interventions')?.addEventListener('click', async () => {
        try {
          const { data: links } = await supabase.from('tutor_links').select('student_id').eq('tutor_id', user.id);
          const students = (links || []).map((l) => l.student_id).filter(Boolean);
          if (!students.length) return UI.showNotification('No linked students.', 'info');
          const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
          for (const sid of students) {
            const { data: perf } = await supabase.from('performance').select('results, created_at').eq('user_id', sid).gte('created_at', since).limit(200);
            const counts = {};
            (perf || []).forEach((row) => {
              (row?.results?.errors || []).forEach((e) => {
                const t = e?.errorType || 'unknown';
                counts[t] = (counts[t] || 0) + 1;
              });
            });
            for (const [errorType, count] of Object.entries(counts)) {
              if (count >= 5) {
                await supabase.from('intervention_alerts').insert([{ tutor_id: user.id, student_id: sid, error_type: errorType, count }]);
              }
            }
          }
          UI.showNotification('Intervention scan complete.', 'success');
          await loadAlerts();
        } catch (e) {
          UI.showNotification(e.message || 'Scan failed', 'error');
        }
      });

      void loadIncomingRequests();
      if (role === 'tutor' || role === 'admin') {
        void loadLinkedStudents();
        void loadAlerts();
      }
    }
  }

  return { render };
})();

window.Profile = Profile;

