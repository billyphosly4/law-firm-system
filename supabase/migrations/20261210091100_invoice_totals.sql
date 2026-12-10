-- ============================================================================
-- LexFlow — invoice item integrity and totals
-- ============================================================================
-- `amount_cents` is derived from quantity and unit price, and invoice totals are
-- always the sum of the line items plus tax. Computing this in the database
-- means a client cannot store a line item whose arithmetic disagrees with the
-- invoice total, even when it holds `billing.manage`.
-- ============================================================================

create or replace function public.set_invoice_item_amount()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.amount_cents := round(new.quantity * new.unit_amount_cents)::integer;
  return new;
end;
$$;

drop trigger if exists invoice_items_set_amount on public.invoice_items;
create trigger invoice_items_set_amount
  before insert or update on public.invoice_items
  for each row execute function public.set_invoice_item_amount();

create or replace function public.set_invoice_total()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.total_cents := new.subtotal_cents + new.tax_cents;
  return new;
end;
$$;

drop trigger if exists invoices_set_total on public.invoices;
create trigger invoices_set_total
  before insert or update on public.invoices
  for each row execute function public.set_invoice_total();

create or replace function public.recalculate_invoice_totals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice_id uuid;
  v_firm_id uuid;
  v_subtotal integer;
begin
  v_invoice_id := coalesce(new.invoice_id, old.invoice_id);
  v_firm_id := coalesce(new.firm_id, old.firm_id);

  select coalesce(sum(ii.amount_cents), 0)
    into v_subtotal
  from public.invoice_items ii
  where ii.firm_id = v_firm_id
    and ii.invoice_id = v_invoice_id;

  update public.invoices i
     set subtotal_cents = v_subtotal
   where i.id = v_invoice_id
     and i.firm_id = v_firm_id;

  return coalesce(new, old);
end;
$$;

drop trigger if exists invoice_items_recalculate_totals on public.invoice_items;
create trigger invoice_items_recalculate_totals
  after insert or update or delete on public.invoice_items
  for each row execute function public.recalculate_invoice_totals();

revoke all on function public.set_invoice_item_amount() from public;
revoke all on function public.set_invoice_total() from public;
revoke all on function public.recalculate_invoice_totals() from public;
