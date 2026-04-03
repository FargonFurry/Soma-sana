// Friends, messaging, feed, study rooms
const Social = (() => {
  async function sendFriendRequest(targetUserId) {
      await supabase.from('friends').insert([{ user_id: Auth.currentUser().id, friend_id: targetUserId, status: 'pending' }]);
  }

  async function acceptFriendRequest(requestId) {
      await supabase.from('friends').update({ status: 'accepted' }).eq('id', requestId);
  }

  async function getFriends() {
      const { data } = await supabase.from('friends')
          .select('friend_id, users!friend_id(email, display_name)')
          .eq('user_id', Auth.currentUser().id)
          .eq('status', 'accepted');
      return data;
  }

  async function sendMessage(toUserId, content, file = null) {
      const encodedContent = Alpha.encode(content);
      let fileUrl = null;
      if (file) {
          // Upload to Supabase Storage
          const { data, error } = await supabase.storage.from('messages').upload(`msg_${Date.now()}_${file.name}`, file);
          if (!error) fileUrl = data.path;
      }
      await supabase.from('messages').insert([{
          from_user: Auth.currentUser().id,
          to_user: toUserId,
          content_encoded: encodedContent,
          file_url: fileUrl,
          expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() // 30 days
      }]);
  }

  async function getMessagesWith(userId) {
      const { data } = await supabase.from('messages')
          .select('*')
          .or(`from_user.eq.${Auth.currentUser().id},to_user.eq.${Auth.currentUser().id}`)
          .order('created_at', { ascending: true });
      // Decode content
      return (data || []).map(m => ({ ...m, content: Alpha.decode(m.content_encoded) }));
  }

  // Study rooms (simplified realtime presence)
  async function joinRoom(roomId) {
      const channel = supabase.channel(`room:${roomId}`);
      channel.on('presence', { event: 'sync' }, () => {
          const state = channel.presenceState();
          updateRoomParticipants(state);
      }).subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
              await channel.track({ user_id: Auth.currentUser().id, online_at: new Date() });
          }
      });
      return channel;
  }

  function updateRoomParticipants(state) {
      const count = Object.keys(state).length;
      document.getElementById('room-participants').innerText = `${count} online`;
  }

  return { sendFriendRequest, acceptFriendRequest, getFriends, sendMessage, getMessagesWith, joinRoom };
})();