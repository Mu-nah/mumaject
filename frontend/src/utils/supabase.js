import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL      = (import.meta.env.VITE_SUPABASE_URL      || '').trim()
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

/* ── Sync user-id cache updated by auth listener ── */
let _userId = null

supabase.auth.getSession().then(({ data: { session } }) => {
  _userId = session?.user?.id ?? null
})

supabase.auth.onAuthStateChange((_event, session) => {
  _userId = session?.user?.id ?? null
})

export const getSupabaseUserId = () => _userId

/* ─────────────────── Auth ─────────────────── */

export const sbSignUp = (email, password, name) =>
  supabase.auth.signUp({
    email,
    password,
    options: { data: { name: (name || '').trim() || undefined } },
  })

export const sbSignIn = (email, password) =>
  supabase.auth.signInWithPassword({ email, password })

/* Uses Google One-Tap credential (id_token) directly — no page redirect */
export const sbSignInWithGoogle = (idToken) =>
  supabase.auth.signInWithIdToken({ provider: 'google', token: idToken })

export const sbSignOut = () => supabase.auth.signOut()

/* Convert a Supabase Session → the identity shape the app uses */
export const sessionToIdentity = (session, guestId) => {
  if (!session?.user) return { mode: 'guest', user: null, userId: guestId }
  const u = session.user
  return {
    mode: 'profile',
    user: {
      id:    u.id,
      email: u.email,
      name:  u.user_metadata?.name || u.user_metadata?.full_name || null,
    },
    userId: u.id,
  }
}

/* ─────────────────── Recordings ─────────────────── */

export const sbListRecordings = (userId) =>
  supabase
    .from('recordings')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

export const sbSaveRecording = async ({ userId, title, blob, duration, transcript, source }) => {
  const ext  = (blob.type || '').includes('ogg') ? 'ogg' : 'webm'
  const path = `${userId}/${Date.now()}.${ext}`

  const { error: uploadErr } = await supabase.storage
    .from('recordings')
    .upload(path, blob, { contentType: blob.type || 'audio/webm', upsert: false })

  if (uploadErr) throw new Error(uploadErr.message)

  const { data, error } = await supabase
    .from('recordings')
    .insert({ user_id: userId, title, storage_path: path, duration, transcript, source })
    .select()
    .single()

  if (error) throw new Error(error.message)
  return data
}

export const sbGetRecordingUrl = async (storagePath) => {
  const { data, error } = await supabase.storage
    .from('recordings')
    .createSignedUrl(storagePath, 3600)
  if (error) throw new Error(error.message)
  return data.signedUrl
}

export const sbDeleteRecording = async (id, storagePath) => {
  if (storagePath) await supabase.storage.from('recordings').remove([storagePath])
  const { error } = await supabase.from('recordings').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

/* ─────────────────── Subscriptions ─────────────────── */

export const sbGetUserPlan = async (userId) => {
  const { data } = await supabase
    .from('user_subscriptions')
    .select('plan, current_period_end')
    .eq('user_id', userId)
    .maybeSingle()
  if (!data) return 'free'
  if (data.current_period_end && new Date(data.current_period_end) < new Date()) return 'free'
  return data.plan || 'free'
}

export const sbSetUserPlan = async (userId, plan, stripeData = {}) => {
  const row = { user_id: userId, plan, updated_at: new Date().toISOString(), ...stripeData }
  const { error } = await supabase
    .from('user_subscriptions')
    .upsert(row, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)
}

/* ─────────────────── Recording updates ─────────────────── */

export const sbUpdateRecordingAI = async (id, { summary, action_items, topics }) => {
  const { error } = await supabase
    .from('recordings')
    .update({ ai_summary: summary, ai_action_items: action_items, ai_topics: topics })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

export const sbUpdateRecording = async (id, { title, transcript, duration }) => {
  const patch = {}
  if (title      !== undefined) patch.title      = title
  if (transcript !== undefined) patch.transcript = transcript
  if (duration   !== undefined) patch.duration   = duration
  const { error } = await supabase.from('recordings').update(patch).eq('id', id)
  if (error) throw new Error(error.message)
}

/* ─────────────────── Workspaces ─────────────────── */

export const sbCreateWorkspace = async (userId, name, description = '') => {
  const { data, error } = await supabase
    .from('workspaces')
    .insert({ owner_id: userId, name, description })
    .select()
    .single()
  if (error) throw new Error(error.message)
  await supabase.from('workspace_members').insert({ workspace_id: data.id, user_id: userId, role: 'admin' })
  return data
}

export const sbGetWorkspaces = async (userId) => {
  const { data, error } = await supabase
    .from('workspace_members')
    .select('role, workspace:workspaces(id, name, description, owner_id, created_at)')
    .eq('user_id', userId)
  if (error) throw new Error(error.message)
  return (data || []).map((row) => ({ ...row.workspace, role: row.role }))
}

export const sbGetWorkspaceMembers = async (workspaceId) => {
  const { data, error } = await supabase
    .from('workspace_members')
    .select('user_id, role, email, created_at')
    .eq('workspace_id', workspaceId)
  if (error) throw new Error(error.message)
  return data || []
}

export const sbInviteMember = async (workspaceId, email, invitedBy) => {
  const { data, error } = await supabase
    .from('workspace_invites')
    .upsert({ workspace_id: workspaceId, email, invited_by: invitedBy, status: 'pending' }, { onConflict: 'workspace_id,email' })
    .select()
    .single()
  if (error) throw new Error(error.message)
  return data
}

export const sbGetWorkspaceInvites = async (workspaceId) => {
  const { data, error } = await supabase
    .from('workspace_invites')
    .select('id, email, status, created_at')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data || []
}

export const sbDeleteWorkspace = async (workspaceId) => {
  const { error } = await supabase.from('workspaces').delete().eq('id', workspaceId)
  if (error) throw new Error(error.message)
}

/* ─────────────────── Usage tracking ─────────────────── */

export const sbGetMonthlyUsage = async (userId, feature = 'envelope_send') => {
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const { count, error } = await supabase
    .from('usage_tracking')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('feature', feature)
    .gte('created_at', monthStart)
  if (error) return 0
  return count || 0
}

export const sbIncrementUsage = async (userId, feature = 'envelope_send') => {
  const { error } = await supabase
    .from('usage_tracking')
    .insert({ user_id: userId, feature, count: 1 })
  if (error) throw new Error(error.message)
}

/* ─────────────────── Recording shares ─────────────────── */

export const sbCreateRecordingShare = async ({ recordingId, storagePath, permission, workspaceId, userId }) => {
  // Generate 30-day signed URL at creation time so non-owners can play the audio
  const { data: urlData, error: urlErr } = await supabase.storage
    .from('recordings')
    .createSignedUrl(storagePath, 60 * 60 * 24 * 30)  // 30 days
  if (urlErr) throw new Error(urlErr.message)

  const row = {
    recording_id: recordingId,
    permission,
    workspace_id: workspaceId || null,
    audio_url: urlData.signedUrl,
    created_by: userId,
    expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  }
  const { data, error } = await supabase
    .from('recording_shares')
    .insert(row)
    .select()
    .single()
  if (error) throw new Error(error.message)
  return data
}

export const sbGetRecordingShare = async (token) => {
  const { data, error } = await supabase
    .from('recording_shares')
    .select('*, recording:recordings(id, title, duration, transcript, source, created_at, ai_summary, ai_action_items, ai_topics)')
    .eq('share_token', token)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

export const sbGetRecordingShares = async (recordingId) => {
  const { data, error } = await supabase
    .from('recording_shares')
    .select('id, share_token, permission, workspace_id, expires_at, created_at')
    .eq('recording_id', recordingId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data || []
}

export const sbDeleteRecordingShare = async (shareId) => {
  const { error } = await supabase.from('recording_shares').delete().eq('id', shareId)
  if (error) throw new Error(error.message)
}
