import { json, preflight, requireString } from '../_shared/http.ts';
import { createAdminClient, createUserClient } from '../_shared/supabase.ts';

const INVITABLE_ROLES = new Set(['admin', 'attorney', 'paralegal', 'staff']);

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Missing Authorization header' }, 401);

  const accessToken = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!accessToken) return json({ error: 'Missing bearer token' }, 401);

  const userClient = createUserClient(authorization);
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !authData.user) return json({ error: 'Invalid session' }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  let firmId: string;
  let email: string;
  let role: string;
  try {
    firmId = requireString(body.firmId, 'firmId');
    email = requireString(body.email, 'email').toLowerCase();
    role = typeof body.role === 'string' ? body.role : 'staff';
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid body' }, 400);
  }

  // The firm id is only a hint: membership and permission are re-checked under
  // the caller's JWT, so one firm can never invite into another.
  const { data: membership, error: membershipError } = await userClient
    .from('firm_members')
    .select('firm_id')
    .eq('firm_id', firmId)
    .eq('user_id', authData.user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (membershipError || !membership) {
    return json({ error: 'No active firm membership' }, 403);
  }

  const { data: canInvite, error: permissionError } = await userClient.rpc(
    'has_firm_permission',
    { target_firm_id: firmId, target_permission: 'members.manage' },
  );
  if (permissionError || canInvite !== true) {
    return json({ error: 'You do not have permission to invite members' }, 403);
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'A valid email address is required' }, 400);
  }
  if (!INVITABLE_ROLES.has(role)) {
    return json({ error: 'Invalid role' }, 400);
  }

  // Only an owner may appoint another admin. Owner is never granted by invite.
  if (role === 'admin') {
    const { data: isOwner } = await userClient.rpc('is_firm_owner', { target_firm_id: firmId });
    if (isOwner !== true) {
      return json({ error: 'Only an owner can invite an administrator' }, 403);
    }
  }

  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const admin = createAdminClient();

  // Random password: the invitee sets their own password through the email link.
  const temporaryPassword = `${crypto.randomUUID()}${crypto.randomUUID()}`;

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password: temporaryPassword,
    email_confirm: false,
    // app_metadata is service-controlled; handle_new_user() trusts only this.
    app_metadata: { firm_id: firmId, role },
    user_metadata: { full_name: fullName },
  });

  if (createError || !created.user) {
    return json({ error: createError?.message ?? 'Could not create the user' }, 400);
  }

  const redirectTo = Deno.env.get('APP_REDIRECT_URL');
  const { error: resetError } = await admin.auth.resetPasswordForEmail(
    email,
    redirectTo ? { redirectTo } : undefined,
  );

  if (resetError) {
    // Roll back the half-created invite; profile + membership cascade.
    await admin.auth.admin.deleteUser(created.user.id);
    return json({ error: 'Could not send the invite email' }, 500);
  }

  if (title) {
    const { error: titleError } = await admin
      .from('firm_members')
      .update({ title })
      .eq('firm_id', firmId)
      .eq('user_id', created.user.id);
    if (titleError) {
      await admin.auth.admin.deleteUser(created.user.id);
      return json({ error: 'Could not finish the invitation' }, 500);
    }
  }

  return json({ userId: created.user.id, email, firmId, role, invited: true }, 201);
});
