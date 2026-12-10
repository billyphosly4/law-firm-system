-- ============================================================================
-- LexFlow RLS policies — catalogs, firms, people, clients, matters
-- ============================================================================
-- Every firm-owned policy checks active membership and a permission; a
-- client-supplied firm_id is only accepted when the caller belongs to it.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Global catalogs (read-only for clients; writes are service_role only)
-- ---------------------------------------------------------------------------

create policy roles_select on public.roles
  for select to authenticated using (true);

create policy permissions_select on public.permissions
  for select to authenticated using (true);

create policy role_permissions_select on public.role_permissions
  for select to authenticated using (true);

create policy plans_select on public.plans
  for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------

create policy profiles_select_self_or_firm on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.shares_firm_with(id));

create policy profiles_insert_self on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Allows a member to leave; the last-owner guard still protects the firm.
create policy profiles_delete_self on public.profiles
  for delete to authenticated
  using (id = auth.uid());

-- ---------------------------------------------------------------------------
-- Firms
-- ---------------------------------------------------------------------------

create policy firms_select_members on public.firms
  for select to authenticated
  using (public.is_firm_member(id));

create policy firms_insert_self_owned on public.firms
  for insert to authenticated
  with check (created_by = auth.uid());

create policy firms_update_managers on public.firms
  for update to authenticated
  using (public.is_firm_member(id) and public.has_firm_permission(id, 'firm.manage'))
  with check (public.is_firm_member(id) and public.has_firm_permission(id, 'firm.manage'));

create policy firms_delete_owners on public.firms
  for delete to authenticated
  using (public.has_firm_permission(id, 'firm.delete'));

-- ---------------------------------------------------------------------------
-- Firm members
-- ---------------------------------------------------------------------------

create policy firm_members_select_members on public.firm_members
  for select to authenticated
  using (public.is_firm_member(firm_id));

create policy firm_members_insert_managers on public.firm_members
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'members.manage')
    and (
      not public.is_owner_role(role_id)
      or public.is_firm_owner(firm_id)
    )
  );

create policy firm_members_update_managers on public.firm_members
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'members.manage')
    and (
      not public.is_owner_role(role_id)
      or public.is_firm_owner(firm_id)
    )
  )
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'members.manage')
    and (
      not public.is_owner_role(role_id)
      or public.is_firm_owner(firm_id)
    )
  );

create policy firm_members_delete_managers on public.firm_members
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'members.manage')
    and (
      not public.is_owner_role(role_id)
      or public.is_firm_owner(firm_id)
    )
  );

-- ---------------------------------------------------------------------------
-- Clients
-- ---------------------------------------------------------------------------

create policy clients_select on public.clients
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'clients.read')
  );

create policy clients_insert on public.clients
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'clients.create')
    and created_by = auth.uid()
  );

create policy clients_update on public.clients
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'clients.update')
  )
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'clients.update')
  );

create policy clients_delete on public.clients
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'clients.delete')
  );

-- ---------------------------------------------------------------------------
-- Matters
-- ---------------------------------------------------------------------------

create policy matters_select_accessible on public.matters
  for select to authenticated
  using (public.can_access_matter(firm_id, id));

create policy matters_insert on public.matters
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'matters.create')
    and created_by = auth.uid()
  );

create policy matters_update on public.matters
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      public.has_firm_permission(firm_id, 'matters.update_all')
      or (
        public.has_firm_permission(firm_id, 'matters.update_assigned')
        and exists (
          select 1
          from public.matter_members mm
          where mm.firm_id = matters.firm_id
            and mm.matter_id = matters.id
            and mm.user_id = auth.uid()
            and mm.access_level in ('lead', 'editor')
        )
      )
    )
  )
  with check (
    public.is_firm_member(firm_id)
    and (
      public.has_firm_permission(firm_id, 'matters.update_all')
      or public.has_firm_permission(firm_id, 'matters.update_assigned')
    )
  );

create policy matters_delete on public.matters
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'matters.delete')
  );

-- ---------------------------------------------------------------------------
-- Matter membership
-- ---------------------------------------------------------------------------

create policy matter_members_select on public.matter_members
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      public.can_access_matter(firm_id, matter_id)
      or public.has_firm_permission(firm_id, 'matters.manage')
    )
  );

create policy matter_members_insert on public.matter_members
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and (
      public.has_firm_permission(firm_id, 'matters.manage')
      or (
        public.is_matter_lead(firm_id, matter_id)
        and public.has_firm_permission(firm_id, 'matters.update_assigned')
      )
    )
    and (
      access_level <> 'lead'
      or public.has_firm_permission(firm_id, 'matters.manage')
    )
  );

create policy matter_members_update on public.matter_members
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      public.has_firm_permission(firm_id, 'matters.manage')
      or (
        public.is_matter_lead(firm_id, matter_id)
        and public.has_firm_permission(firm_id, 'matters.update_assigned')
      )
    )
  )
  with check (
    public.is_firm_member(firm_id)
    and (
      public.has_firm_permission(firm_id, 'matters.manage')
      or (
        public.is_matter_lead(firm_id, matter_id)
        and public.has_firm_permission(firm_id, 'matters.update_assigned')
      )
    )
    and (
      access_level <> 'lead'
      or public.has_firm_permission(firm_id, 'matters.manage')
    )
  );

create policy matter_members_delete on public.matter_members
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      public.has_firm_permission(firm_id, 'matters.manage')
      or (
        public.is_matter_lead(firm_id, matter_id)
        and public.has_firm_permission(firm_id, 'matters.update_assigned')
      )
    )
    and user_id <> auth.uid()
  );
