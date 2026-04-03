// Quests, XP, leaderboard
const Gamification = (() => {
  function clampInt(n, min, max) {
    const x = Number(n);
    if (!Number.isFinite(x)) return min;
    return Math.max(min, Math.min(max, Math.trunc(x)));
  }

  function weekStartUTC(d = new Date()) {
    const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0));
    // getUTCDay: 0 Sunday ... 1 Monday
    const day = dt.getUTCDay();
    const diffToMonday = (day === 0 ? -6 : 1 - day);
    dt.setUTCDate(dt.getUTCDate() + diffToMonday);
    return dt;
  }

  function leagueFromXp(xp) {
    const v = Number(xp) || 0;
    if (v < 100) return 'Stone';
    if (v < 300) return 'Bronze';
    if (v < 600) return 'Silver';
    if (v < 1000) return 'Gold';
    if (v < 1500) return 'Platinum';
    if (v < 2000) return 'Diamond';
    return 'Legendary';
  }

  function leagueFromWeeklyXp(weeklyXp) {
    // Use the same mapping as requested, but on weekly_xp bucket.
    return leagueFromXp(weeklyXp);
  }

  function shouldRecalcLeague(statsRow) {
    // Recalculate when week_start changes in DB or missing.
    const todayStart = weekStartUTC(new Date());
    const todayIso = todayStart.toISOString().slice(0, 10);
    return statsRow?.weekly_xp_week_start ? statsRow.weekly_xp_week_start !== todayIso : true;
  }

  async function maybeRecalcWeekAndLeague(userId) {
    const { data: stats } = await supabase.from('user_stats').select('*').eq('user_id', userId).single();
    if (!stats) return null;

    const todayStart = weekStartUTC(new Date());
    const todayIso = todayStart.toISOString().slice(0, 10);

    if (stats.weekly_xp_week_start !== todayIso) {
      // reset weekly_xp when week changes
      await supabase
        .from('user_stats')
        .update({ weekly_xp: 0, weekly_xp_week_start: todayIso })
        .eq('user_id', userId);
      return todayIso;
    }
    return todayIso;
  }

  async function getUserStatsRow(userId) {
    const { data: stats } = await supabase.from('user_stats').select('*').eq('user_id', userId).single();
    return stats || null;
  }

  async function awardStudyCoins(userId, amount, reason) {
    // Coins live in `user_stats.study_coins` (per existing schema)
    const { data: stats } = await supabase.from('user_stats').select('*').eq('user_id', userId).single();
    if (stats) {
      await supabase.from('user_stats').update({ study_coins: (stats.study_coins || 0) + amount }).eq('user_id', userId);
    } else {
      await supabase.from('user_stats').insert([{ user_id: userId, study_coins: amount, streak: 0, longest_streak: 0, total_xp: 0, weekly_xp: 0 }]);
    }
    // Optionally record reason later via activity_feed (Phase 4)
    void reason;
  }

  async function awardWeeklyXp(userId, amount) {
    await maybeRecalcWeekAndLeague(userId);
    const { data: stats } = await supabase.from('user_stats').select('*').eq('user_id', userId).single();
    if (!stats) return;
    await supabase
      .from('user_stats')
      .update({ weekly_xp: (stats.weekly_xp || 0) + amount })
      .eq('user_id', userId);
  }

  function computeComebackBonus({ last_active }) {
    if (!last_active) return null;
    const last = new Date(last_active);
    const diffDays = Math.floor((Date.now() - last.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays >= 2) return { xp: 50, coins: 5 };
    return null;
  }

  async function applyComebackBonusIfNeeded(userId) {
    const stats = await getUserStatsRow(userId);
    const bonus = computeComebackBonus({ last_active: stats?.last_active });
    if (!bonus) return;
    // Update last_active regardless in updateStreak; this is just reward.
    await awardXP(userId, bonus.xp, 'come_back_bonus');
    await awardStudyCoins(userId, bonus.coins, 'come_back_bonus');
  }

  async function updateStreakWithFreeze(userId) {
    const { data: stats } = await supabase.from('user_stats').select('*').eq('user_id', userId).single();
    const lastActive = stats?.last_active ? new Date(stats.last_active) : null;

    let streak = stats?.streak || 0;
    let longest = stats?.longest_streak || 0;
    let freezes = stats?.streak_freezes || 0;

    const today = new Date();
    const todayStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 0, 0, 0));
    const lastStart = lastActive
      ? new Date(Date.UTC(lastActive.getUTCFullYear(), lastActive.getUTCMonth(), lastActive.getUTCDate(), 0, 0, 0))
      : null;

    if (!lastStart) {
      await supabase
        .from('user_stats')
        .update({ streak: 1, longest_streak: Math.max(1, longest), last_active: today.toISOString() })
        .eq('user_id', userId);
      return { streak: 1, freezes };
    }

    const diffDays = Math.floor((todayStart.getTime() - lastStart.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) {
      // same day: keep streak
    } else if (diffDays === 1) {
      streak = streak + 1;
    } else if (diffDays >= 2) {
      // If exactly one missed day (diffDays==2) and freezes exist, consume 1 and keep streak.
      if (diffDays === 2 && freezes > 0) {
        freezes -= 1;
        streak = streak; // protected
      } else {
        streak = 0;
      }
    }

    longest = Math.max(longest, streak);
    await supabase
      .from('user_stats')
      .update({ streak, longest_streak: longest, last_active: today.toISOString(), streak_freezes: freezes })
      .eq('user_id', userId);

    return { streak, freezes };
  }

  async function awardXP(userId, amount, reason) {
      // Update user stats
    const { data: stats } = await supabase.from('user_stats').select('*').eq('user_id', userId).single();
      if (stats) {
          await supabase.from('user_stats').update({ total_xp: stats.total_xp + amount }).eq('user_id', userId);
      } else {
      await supabase.from('user_stats').insert([{ user_id: userId, total_xp: amount, streak: 0, longest_streak: 0, weekly_xp: amount }]);
      }
      // Check quests
      await checkQuests(userId, reason);

    // Weekly xp rollup
    try {
      await awardWeeklyXp(userId, amount);
    } catch (e) {
      console.error('Gamification: weekly_xp update failed', e);
    }
  }

  async function checkQuests(userId, action) {
      // Check daily quests from config
      const today = new Date().toISOString().split('T')[0];
      const { data: questProgress } = await supabase.from('quest_progress').select('*').eq('user_id', userId).eq('date', today);
      // For simplicity, just increment a counter if action matches quest condition
      // Actually, we would have a more complex mapping
  }

  async function updateStreak(userId) {
    // Phase 3: streak freeze + comeback handled elsewhere (applyComebackBonusIfNeeded)
    await updateStreakWithFreeze(userId);
  }

  async function getLeaderboard(epoch = 'week') {
      // epoch: day, week, month, year
      // In real implementation, we'd compute XP gained in that period
    const selectCols = epoch === 'week' ? 'user_id, weekly_xp' : 'user_id, total_xp';
    const orderCol = epoch === 'week' ? 'weekly_xp' : 'total_xp';
    const { data } = await supabase.from('user_stats').select(selectCols).order(orderCol, { ascending: false }).limit(50);
      return data;
  }

  async function purchaseStreakFreeze(userId, cost = 10) {
    const stats = await getUserStatsRow(userId);
    const coins = stats?.study_coins || 0;
    if (coins < cost) throw new Error('Not enough study coins.');

    await supabase
      .from('user_stats')
      .update({ study_coins: coins - cost, streak_freezes: (stats?.streak_freezes || 0) + 1 })
      .eq('user_id', userId);
  }

  async function getCurrentLeagueForUser(userId) {
    await maybeRecalcWeekAndLeague(userId);
    const stats = await getUserStatsRow(userId);
    const weekly = stats?.weekly_xp || 0;
    return leagueFromWeeklyXp(weekly);
  }

  async function awardBadge(userId, badgeId) {
    if (!APP_CONFIG?.features?.badges) return false;
    try {
      const { error } = await supabase.from('user_badges').insert([{ user_id: userId, badge_id: badgeId }]);
      if (error) {
        // ignore duplicates / constraint errors
        return false;
      }
      UI.showNotification(`Badge earned: ${badgeId}`, 'success');
      return true;
    } catch {
      return false;
    }
  }

  async function maybeAwardBadgesAfterPaper({ userId, paperTopic, accuracy }) {
    if (!APP_CONFIG?.features?.badges) return;
    // first paper
    try {
      const { data: perf } = await supabase.from('performance').select('paper_id').eq('user_id', userId).limit(1);
      if ((perf || []).length >= 1) {
        await awardBadge(userId, 'first_paper');
      }
    } catch {
      // ignore
    }

    // algebra master (track in localStorage for simplicity)
    try {
      const isAlgebra = String(paperTopic || '').toLowerCase().includes('algebra');
      if (isAlgebra && Number(accuracy) >= 90) {
        const key = `algebra_master_hits_${userId}`;
        const prev = Number(localStorage.getItem(key) || 0);
        const next = prev + 1;
        localStorage.setItem(key, String(next));
        if (next >= 3) await awardBadge(userId, 'algebra_master');
      }
    } catch {
      // ignore
    }
  }

  async function maybeAwardBadgesAfterStreak({ userId }) {
    if (!APP_CONFIG?.features?.badges) return;
    try {
      const stats = await getUserStatsRow(userId);
      if ((stats?.streak || 0) >= 7) await awardBadge(userId, 'streak_7');
    } catch {
      // ignore
    }
  }

  async function maybeAwardHelperBadgeForPostOwner({ postOwnerId }) {
    if (!APP_CONFIG?.features?.badges) return;
    if (!postOwnerId) return;
    // Helper: receive 5 upvotes on your posts (best-effort using post_upvotes join)
    try {
      const { data: posts } = await supabase.from('forum_posts').select('id').eq('user_id', postOwnerId).limit(200);
      const postIds = (posts || []).map((p) => p.id).filter(Boolean);
      if (!postIds.length) return;
      const { data: ups } = await supabase.from('post_upvotes').select('post_id').in('post_id', postIds).limit(2000);
      const count = (ups || []).length;
      if (count >= 5) await awardBadge(postOwnerId, 'helper');
    } catch {
      // ignore
    }
  }

  function subscribeToLeagueChanges(userId) {
    if (!APP_CONFIG?.features?.realtimeLeagueNotifs) return null;
    try {
      const channel = supabase
        .channel(`user-stats-${userId}`)
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'user_stats', filter: `user_id=eq.${userId}` },
          (payload) => {
            const nextWeekly = payload?.new?.weekly_xp ?? 0;
            const prevWeekly = payload?.old?.weekly_xp ?? 0;
            const prevLeague = leagueFromWeeklyXp(prevWeekly);
            const nextLeague = leagueFromWeeklyXp(nextWeekly);
            if (prevLeague !== nextLeague) {
              const msg = `League update: ${prevLeague} → ${nextLeague}`;
              UI.showNotification(msg, 'success');
            }
          }
        )
        .subscribe();
      return channel;
    } catch {
      return null;
    }
  }

  async function applyDailyLoginBonus(userId) {
    // Ensure daily_login bonus once per local date.
    const todayKey = new Date().toISOString().slice(0, 10);
    const localKey = `daily_login_bonus_${userId}_${todayKey}`;
    if (localStorage.getItem(localKey) === '1') return;
    localStorage.setItem(localKey, '1');
    await awardXP(userId, 0, 'daily_login'); // XP only via UI? keep neutral
    await awardStudyCoins(userId, 2, 'daily_login');
  }

  return {
    awardXP,
    awardStudyCoins,
    updateStreak,
    getLeaderboard,
    purchaseStreakFreeze,
    getCurrentLeagueForUser,
    applyComebackBonusIfNeeded,
    applyDailyLoginBonus,
    leagueFromWeeklyXp,
    awardBadge,
    maybeAwardBadgesAfterPaper,
    maybeAwardBadgesAfterStreak,
    maybeAwardHelperBadgeForPostOwner,
    subscribeToLeagueChanges,
  };
})();