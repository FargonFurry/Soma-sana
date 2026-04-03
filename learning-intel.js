// Weak topic detection, recommendations
const LearningIntel = (() => {
  async function getWeakTopics() {
      const user = Auth.currentUser();
      if (!user) return [];
      const { data: performance } = await supabase.from('performance')
          .select('*')
          .eq('user_id', user.id);
      // Aggregate error types by topic
      const topics = {};
      for (const record of performance || []) {
          const paper = await supabase.from('papers').select('topic').eq('id', record.paper_id).single();
          const topic = paper.data?.topic || 'unknown';
          if (!topics[topic]) topics[topic] = { total: 0, errors: 0 };
          topics[topic].total++;
          if (record.results && record.results.errors) topics[topic].errors += record.results.errors.length;
      }
      const weak = Object.entries(topics).map(([topic, stats]) => ({ topic, accuracy: 1 - stats.errors / stats.total })).sort((a,b) => a.accuracy - b.accuracy);
      return weak;
  }

  async function getRecommendations() {
      const weak = await getWeakTopics();
      if (weak.length) {
          const topWeak = weak[0];
          return `Focus today: ${topWeak.topic} (accuracy ${(topWeak.accuracy*100).toFixed(0)}%)`;
      }
      return "Great! Keep up your current pace.";
  }

  async function generateStudyPlan(examDate, subjects) {
      const user = Auth.currentUser();
      if (!user) throw new Error('Not logged in');
      // Call AI
      if (localStorage.getItem('demoMode') === '1') {
          const days = 7;
          return Array.from({ length: days }).map((_, i) => ({
              day: i + 1,
              activities: [`Demo study session for ${subjects} (day ${i + 1}).`],
          }));
      }

      const provider = (() => {
          try {
              const profileStr = localStorage.getItem('userProfile');
              if (!profileStr) return 'openai';
              return JSON.parse(profileStr)?.preferred_ai_provider || 'openai';
          } catch {
              return 'openai';
          }
      })();
      let tokenPresent = false;
      try {
          const sessionRes = await supabase?.auth?.getSession?.();
          tokenPresent = !!sessionRes?.data?.session?.access_token;
      } catch {
          tokenPresent = false;
      }
      // #region agent log
      fetch('http://127.0.0.1:7884/ingest/aab067f7-8f83-4554-b3f5-3e9df2085127', {
          method: 'POST',
          headers: {
              'Content-Type': 'application/json',
              'X-Debug-Session-Id': 'f6a665',
          },
          body: JSON.stringify({
              sessionId: 'f6a665',
              runId: 'pre-fix',
              hypothesisId: 'H1',
              location: 'learning-intel.js:generateStudyPlan',
              message: 'edge_function_auth_token_presence',
              data: { tokenPresent, authorizationHeaderSet: false },
              timestamp: Date.now(),
          }),
      }).catch(() => {});
      // #endregion
      const response = await fetch(APP_CONFIG.edgeFunctionUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
              userId: user.id,
              prompt: `Generate a daily study plan from today to ${examDate} covering subjects: ${subjects}. Include time blocks and topics. Return JSON array of days with activities.`,
              provider,
          })
      });
      const data = await response.json();
      return data.plan;
  }

  return { getWeakTopics, getRecommendations, generateStudyPlan };
})();