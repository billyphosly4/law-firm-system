-- ============================================================================
-- LexFlow RLS policies — documents, tasks, calendar, billing, audit
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Documents
-- ---------------------------------------------------------------------------

create policy documents_select on public.documents
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      uploaded_by = auth.uid()
      or (visibility = 'firm' and public.has_firm_permission(firm_id, 'documents.read_all'))
      or (
        visibility = 'matter'
        and matter_id is not null
        and public.can_access_matter(firm_id, matter_id)
      )
    )
  );

create policy documents_insert on public.documents
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'documents.upload')
    and uploaded_by = auth.uid()
    and (matter_id is null or public.can_access_matter(firm_id, matter_id))
    and (
      visibility <> 'firm'
      or public.has_firm_permission(firm_id, 'documents.read_all')
    )
  );

create policy documents_update on public.documents
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      uploaded_by = auth.uid()
      or public.has_firm_permission(firm_id, 'documents.manage')
    )
    and (matter_id is null or public.can_access_matter(firm_id, matter_id))
  )
  with check (
    public.is_firm_member(firm_id)
    and (
      uploaded_by = auth.uid()
      or public.has_firm_permission(firm_id, 'documents.manage')
    )
    and (matter_id is null or public.can_access_matter(firm_id, matter_id))
    and (
      visibility <> 'firm'
      or public.has_firm_permission(firm_id, 'documents.read_all')
    )
  );

create policy documents_delete on public.documents
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'documents.manage')
    and (matter_id is null or public.can_access_matter(firm_id, matter_id))
  );

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------

create policy tasks_select on public.tasks
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      assigned_to = auth.uid()
      or created_by = auth.uid()
      or public.has_firm_permission(firm_id, 'tasks.read_all')
      or (matter_id is not null and public.can_access_matter(firm_id, matter_id))
    )
  );

create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'tasks.create')
    and created_by = auth.uid()
    and (matter_id is null or public.can_access_matter(firm_id, matter_id))
  );

create policy tasks_update on public.tasks
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      (
        public.has_firm_permission(firm_id, 'tasks.manage')
        and (matter_id is null or public.can_access_matter(firm_id, matter_id))
      )
      or assigned_to = auth.uid()
      or created_by = auth.uid()
      or (
        public.has_firm_permission(firm_id, 'tasks.update_assigned')
        and matter_id is not null
        and public.can_access_matter(firm_id, matter_id)
      )
    )
  )
  with check (
    public.is_firm_member(firm_id)
    and (matter_id is null or public.can_access_matter(firm_id, matter_id))
  );

create policy tasks_delete on public.tasks
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      created_by = auth.uid()
      or (
        public.has_firm_permission(firm_id, 'tasks.manage')
        and (matter_id is null or public.can_access_matter(firm_id, matter_id))
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Court events
-- ---------------------------------------------------------------------------

create policy court_events_select on public.court_events
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'calendar.read')
    and public.can_access_matter(firm_id, matter_id)
  );

create policy court_events_insert on public.court_events
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'calendar.manage')
    and public.can_access_matter(firm_id, matter_id)
    and created_by = auth.uid()
  );

create policy court_events_update on public.court_events
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'calendar.manage')
    and public.can_access_matter(firm_id, matter_id)
  )
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'calendar.manage')
    and public.can_access_matter(firm_id, matter_id)
  );

create policy court_events_delete on public.court_events
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'calendar.manage')
    and public.can_access_matter(firm_id, matter_id)
  );

-- ---------------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------------

create policy invoices_select on public.invoices
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      public.has_firm_permission(firm_id, 'billing.read')
      or (
        public.has_firm_permission(firm_id, 'billing.read_assigned')
        and public.can_access_matter(firm_id, matter_id)
      )
    )
  );

create policy invoices_insert on public.invoices
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
    and created_by = auth.uid()
  );

create policy invoices_update on public.invoices
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  )
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

create policy invoices_delete on public.invoices
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

-- ---------------------------------------------------------------------------
-- Invoice items
-- ---------------------------------------------------------------------------

create policy invoice_items_select on public.invoice_items
  for select to authenticated
  using (public.can_read_invoice(firm_id, invoice_id));

create policy invoice_items_insert on public.invoice_items
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

create policy invoice_items_update on public.invoice_items
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  )
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

create policy invoice_items_delete on public.invoice_items
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

-- ---------------------------------------------------------------------------
-- Subscriptions
-- ---------------------------------------------------------------------------

create policy subscriptions_select on public.subscriptions
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.read')
  );

create policy subscriptions_insert on public.subscriptions
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

create policy subscriptions_update on public.subscriptions
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  )
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

create policy subscriptions_delete on public.subscriptions
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------

create policy payments_select on public.payments
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and (
      public.has_firm_permission(firm_id, 'billing.read')
      or (
        public.has_firm_permission(firm_id, 'billing.read_assigned')
        and invoice_id is not null
        and public.can_read_invoice(firm_id, invoice_id)
      )
    )
  );

create policy payments_insert on public.payments
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

create policy payments_update on public.payments
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  )
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

create policy payments_delete on public.payments
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'billing.manage')
  );

-- ---------------------------------------------------------------------------
-- Audit logs (append-only: no UPDATE/DELETE policies or grants)
-- ---------------------------------------------------------------------------

create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'audit.read')
  );

create policy audit_logs_insert on public.audit_logs
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'audit.write')
    and actor_id = auth.uid()
  );
