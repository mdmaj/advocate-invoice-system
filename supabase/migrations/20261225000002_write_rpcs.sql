-- AdvocateDesk cloud write RPCs (PREPARED ONLY — NOT APPLIED).
-- Every mutation is a SECURITY DEFINER function that enforces active workspace
-- membership itself. The authenticated role has SELECT-only table grants, so
-- all app writes must pass through these RPCs. No client role can modify
-- workspace membership, historical audit rows, invoice sequences directly, or
-- local-only settings (`security`, `seed.*`).

-- Returns the verified Firebase UID from the Supabase Third-Party Auth JWT, or
-- raises unless the caller is one of the three active equal workspace owners.
create or replace function public.cloud_require_member()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid text;
begin
  v_uid := nullif(auth.jwt() ->> 'sub', '');
  if v_uid is null or not public.is_active_member() then
    raise exception 'Your account is not an active owner of the AdvocateDesk workspace.' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

revoke all on function public.cloud_require_member() from public, anon, authenticated;

create or replace function public.cloud_check_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_role text;
begin
  v_actor := public.cloud_require_member();
  select role into v_role
    from public.workspace_members
   where workspace_id = 'advocatedesk' and firebase_uid = v_actor and active = true;
  return jsonb_build_object(
    'ok', true,
    'workspaceId', 'advocatedesk',
    'firebaseUid', v_actor,
    'role', coalesce(v_role, 'member')
  );
end;
$$;

revoke all on function public.cloud_check_access() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Advocates
-- ---------------------------------------------------------------------------

create or replace function public.cloud_create_advocate(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_name text;
  v_qualification text;
  v_email text;
  v_id bigint;
begin
  v_actor := public.cloud_require_member();
  v_name := btrim(coalesce(p_payload ->> 'name', ''));
  v_qualification := btrim(coalesce(p_payload ->> 'qualification', ''));
  v_email := btrim(coalesce(p_payload ->> 'email', ''));
  if v_name = '' then raise exception 'Advocate name is required.'; end if;
  if length(v_name) > 160 then raise exception 'Advocate name is too long.'; end if;
  if v_qualification = '' then raise exception 'Qualification is required.'; end if;
  if length(v_qualification) > 200 then raise exception 'Qualification is too long.'; end if;
  if exists (select 1 from public.advocates a where lower(a.name) = lower(v_name)) then
    raise exception 'An advocate with this name already exists.';
  end if;
  insert into public.advocates (name, qualification, address, phone, email, pan_number, status, created_at, updated_at)
  values (
    v_name,
    v_qualification,
    btrim(coalesce(p_payload ->> 'address', '')),
    btrim(coalesce(p_payload ->> 'phone', '')),
    v_email,
    upper(btrim(coalesce(p_payload ->> 'panNumber', ''))),
    'active',
    now(),
    now()
  )
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.cloud_update_advocate(p_id bigint, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_name text;
  v_qualification text;
begin
  v_actor := public.cloud_require_member();
  if not exists (select 1 from public.advocates where id = p_id) then
    raise exception 'Advocate not found.';
  end if;
  v_name := btrim(coalesce(p_payload ->> 'name', ''));
  v_qualification := btrim(coalesce(p_payload ->> 'qualification', ''));
  if v_name = '' then raise exception 'Advocate name is required.'; end if;
  if length(v_name) > 160 then raise exception 'Advocate name is too long.'; end if;
  if v_qualification = '' then raise exception 'Qualification is required.'; end if;
  if length(v_qualification) > 200 then raise exception 'Qualification is too long.'; end if;
  if exists (
    select 1 from public.advocates a
     where a.id <> p_id and lower(a.name) = lower(v_name)
  ) then
    raise exception 'An advocate with this name already exists.';
  end if;
  update public.advocates
     set name = v_name,
         qualification = v_qualification,
         address = btrim(coalesce(p_payload ->> 'address', '')),
         phone = btrim(coalesce(p_payload ->> 'phone', '')),
         email = btrim(coalesce(p_payload ->> 'email', '')),
         pan_number = upper(btrim(coalesce(p_payload ->> 'panNumber', ''))),
         updated_at = now()
   where id = p_id;
  return jsonb_build_object('id', p_id);
end;
$$;

create or replace function public.cloud_toggle_advocate_status(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_status text;
begin
  v_actor := public.cloud_require_member();
  select status into v_status from public.advocates where id = p_id for update;
  if not found then raise exception 'Advocate not found.'; end if;
  update public.advocates
     set status = case when v_status = 'active' then 'inactive' else 'active' end,
         updated_at = now()
   where id = p_id;
  return jsonb_build_object('id', p_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Companies (including advocate links and template rows generated by the app)
-- ---------------------------------------------------------------------------

create or replace function public.cloud_insert_company_templates(p_company_id bigint, p_templates jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  if p_templates is null or jsonb_typeof(p_templates) <> 'array' or jsonb_array_length(p_templates) = 0 then
    raise exception 'At least one invoice template is required for a company.';
  end if;
  for v_item in select value from jsonb_array_elements(p_templates) loop
    insert into public.invoice_templates (
      company_id, template_name, template_configuration, is_default, created_at, updated_at
    ) values (
      p_company_id,
      coalesce(v_item ->> 'templateName', 'Invoice Template'),
      coalesce(v_item -> 'templateConfiguration', '{}'::jsonb),
      coalesce((v_item ->> 'isDefault')::boolean, false),
      now(),
      now()
    );
  end loop;
end;
$$;

revoke all on function public.cloud_insert_company_templates(bigint, jsonb) from public, anon, authenticated;

create or replace function public.cloud_save_company(p_id bigint, p_payload jsonb, p_templates jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_name text;
  v_short_name text;
  v_template_key text;
  v_advocate_id bigint;
  v_company_id bigint;
  v_previous_template_key text;
begin
  v_actor := public.cloud_require_member();
  v_name := btrim(coalesce(p_payload ->> 'name', ''));
  v_short_name := btrim(coalesce(p_payload ->> 'shortName', ''));
  v_template_key := coalesce(nullif(btrim(coalesce(p_payload ->> 'templateKey', '')), ''), 'standard');
  if v_name = '' then raise exception 'Company name is required.'; end if;
  if length(v_name) > 200 then raise exception 'Company name is too long.'; end if;
  if v_short_name = '' then raise exception 'Short name is required.'; end if;
  if length(v_short_name) > 60 then raise exception 'Short name is too long.'; end if;

  if exists (
    select 1 from public.companies c
     where (p_id is null or c.id <> p_id) and lower(c.name) = lower(v_name)
  ) then
    raise exception 'A company with this name already exists.';
  end if;
  if exists (
    select 1 from public.companies c
     where (p_id is null or c.id <> p_id) and lower(c.short_name) = lower(v_short_name)
  ) then
    raise exception 'A company with this short name already exists.';
  end if;

  for v_advocate_id in
    select distinct (value)::bigint
      from jsonb_array_elements_text(coalesce(p_payload -> 'advocateIds', '[]'::jsonb))
  loop
    if not exists (select 1 from public.advocates a where a.id = v_advocate_id) then
      raise exception 'One of the selected advocates no longer exists.';
    end if;
  end loop;

  if p_id is null then
    insert into public.companies (
      name, short_name, category, address, contact_details, gstin, template_key, status, created_at, updated_at
    ) values (
      v_name,
      v_short_name,
      btrim(coalesce(p_payload ->> 'category', '')),
      btrim(coalesce(p_payload ->> 'address', '')),
      btrim(coalesce(p_payload ->> 'contactDetails', '')),
      upper(btrim(coalesce(p_payload ->> 'gstin', ''))),
      v_template_key,
      'active',
      now(),
      now()
    ) returning id into v_company_id;
    perform public.cloud_insert_company_templates(v_company_id, p_templates);
  else
    select template_key into v_previous_template_key
      from public.companies where id = p_id for update;
    if not found then raise exception 'Company not found.'; end if;
    update public.companies
       set name = v_name,
           short_name = v_short_name,
           category = btrim(coalesce(p_payload ->> 'category', '')),
           address = btrim(coalesce(p_payload ->> 'address', '')),
           contact_details = btrim(coalesce(p_payload ->> 'contactDetails', '')),
           gstin = upper(btrim(coalesce(p_payload ->> 'gstin', ''))),
           template_key = v_template_key,
           updated_at = now()
     where id = p_id;
    v_company_id := p_id;

    if v_previous_template_key is distinct from v_template_key then
      if exists (select 1 from public.invoices i where i.company_id = p_id) then
        update public.invoice_templates
           set is_default = false, updated_at = now()
         where company_id = p_id;
      else
        delete from public.invoice_templates where company_id = p_id;
      end if;
      perform public.cloud_insert_company_templates(p_id, p_templates);
    end if;
  end if;

  delete from public.advocate_companies where company_id = v_company_id;
  insert into public.advocate_companies (advocate_id, company_id, created_at)
  select distinct (value)::bigint, v_company_id, now()
    from jsonb_array_elements_text(coalesce(p_payload -> 'advocateIds', '[]'::jsonb));

  return jsonb_build_object('id', v_company_id);
end;
$$;

create or replace function public.cloud_toggle_company_status(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_status text;
begin
  v_actor := public.cloud_require_member();
  select status into v_status from public.companies where id = p_id for update;
  if not found then raise exception 'Company not found.'; end if;
  update public.companies
     set status = case when v_status = 'active' then 'inactive' else 'active' end,
         updated_at = now()
   where id = p_id;
  return jsonb_build_object('id', p_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Invoice helpers
-- ---------------------------------------------------------------------------

create or replace function public.cloud_insert_invoice_items(p_invoice_id bigint, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_count integer := 0;
  v_order_date date;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one invoice entry.';
  end if;
  if jsonb_array_length(p_items) > 500 then
    raise exception 'An invoice cannot contain more than 500 entries.';
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_order_date := nullif(btrim(coalesce(v_item ->> 'orderDate', '')), '')::date;
    insert into public.invoice_items (
      invoice_id, position, serial_number, borrower_name, loan_number, case_number, order_date,
      location, description, quantity, rate, amount, extra_fields
    ) values (
      p_invoice_id,
      coalesce((v_item ->> 'position')::integer, 1),
      coalesce((v_item ->> 'serialNumber')::integer, 1),
      coalesce(v_item ->> 'borrowerName', ''),
      coalesce(v_item ->> 'loanNumber', ''),
      coalesce(v_item ->> 'caseNumber', ''),
      v_order_date,
      coalesce(v_item ->> 'location', ''),
      coalesce(v_item ->> 'description', ''),
      round(coalesce((v_item ->> 'quantity')::numeric, 1), 2),
      round(coalesce((v_item ->> 'rate')::numeric, 0), 2),
      round(coalesce((v_item ->> 'amount')::numeric, 0), 2),
      coalesce(v_item -> 'extraFields', '{}'::jsonb)
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.cloud_insert_invoice_items(bigint, jsonb) from public, anon, authenticated;

create or replace function public.cloud_validate_invoice_refs(
  p_advocate_id bigint,
  p_company_id bigint,
  p_template_id bigint
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.advocates where id = p_advocate_id) then
    raise exception 'Selected advocate was not found.';
  end if;
  if not exists (select 1 from public.companies where id = p_company_id) then
    raise exception 'Selected company was not found.';
  end if;
  if not exists (
    select 1 from public.invoice_templates t
     where t.id = p_template_id and t.company_id = p_company_id
  ) then
    raise exception 'The selected template does not belong to the selected company.';
  end if;
end;
$$;

revoke all on function public.cloud_validate_invoice_refs(bigint, bigint, bigint) from public, anon, authenticated;

create or replace function public.cloud_validate_manual_invoice_number(p_number text, p_exclude_id bigint default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_manual_enabled boolean;
  v_number text;
begin
  select (value ->> 'manualEntryEnabled')::boolean into v_manual_enabled
    from public.settings where key = 'numbering';
  if coalesce(v_manual_enabled, false) is not true then
    raise exception 'Manual invoice number entry is disabled in Settings → Invoice Numbering.';
  end if;
  v_number := btrim(coalesce(p_number, ''));
  if v_number = '' then raise exception 'Invoice number is required.'; end if;
  if length(v_number) > 60 then raise exception 'Invoice number is too long.'; end if;
  if v_number !~ '^[A-Za-z0-9][A-Za-z0-9/\-_. ]*$' then
    raise exception 'Invoice number may only contain letters, numbers, spaces, /, -, _ and .';
  end if;
  if exists (
    select 1 from public.invoices i
     where lower(i.invoice_number) = lower(v_number)
       and (p_exclude_id is null or i.id <> p_exclude_id)
  ) then
    raise exception 'This invoice number is already in use. Invoice numbers must be unique.';
  end if;
  return v_number;
end;
$$;

revoke all on function public.cloud_validate_manual_invoice_number(text, bigint) from public, anon, authenticated;

-- Server-side integrity check for invoice item amounts and totals. Mirrors the
-- shared computeInvoiceTotals logic so clients cannot store inconsistent totals.
create or replace function public.cloud_validate_invoice_totals(
  p_template_id bigint,
  p_metadata jsonb,
  p_items jsonb,
  p_subtotal numeric,
  p_tax numeric,
  p_total numeric
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_format text;
  v_tax_mode text;
  v_tax_rate numeric := 0;
  v_item jsonb;
  v_index integer := 0;
  v_qty numeric;
  v_rate numeric;
  v_extra jsonb;
  v_expected numeric;
  v_sum numeric := 0;
  v_tax_expected numeric;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return;
  end if;
  select coalesce(t.template_configuration ->> 'format', 'standard')
    into v_format
    from public.invoice_templates t
   where t.id = p_template_id;
  if v_format is null then
    raise exception 'Selected invoice template was not found.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_index := v_index + 1;
    v_qty := coalesce((v_item ->> 'quantity')::numeric, 1);
    v_rate := coalesce((v_item ->> 'rate')::numeric, 0);
    v_extra := coalesce(v_item -> 'extraFields', '{}'::jsonb);
    if jsonb_typeof(v_extra) <> 'object' then
      v_extra := '{}'::jsonb;
    end if;
    if v_format = 'home-credit' then
      v_expected := round(
        v_qty * (case when v_extra ? 'payoutGrid'
                      then coalesce((v_extra ->> 'payoutGrid')::numeric, 0)
                      else v_rate end)
        + coalesce((v_extra ->> 'campCharges')::numeric, 0)
        + coalesce((v_extra ->> 'miscExpenses')::numeric, 0)
        + coalesce((v_extra ->> 'courtFee')::numeric, 0),
        2
      );
    elsif v_format = 'indusind' then
      v_expected := round(v_qty * v_rate + coalesce((v_extra ->> 'stampDuty')::numeric, 0), 2);
    else
      v_expected := round(v_qty * v_rate, 2);
    end if;
    if abs(round(coalesce((v_item ->> 'amount')::numeric, 0), 2) - v_expected) > 0.005 then
      raise exception 'Invoice entry % amount does not match its quantity and rate.', v_index;
    end if;
    v_sum := v_sum + v_expected;
  end loop;

  if abs(round(coalesce(p_subtotal, 0), 2) - round(v_sum, 2)) > 0.005 then
    raise exception 'Invoice subtotal does not match the sum of its entries.';
  end if;

  v_tax_mode := coalesce(nullif(btrim(coalesce(p_metadata ->> 'taxMode', '')), ''), 'none');
  if v_tax_mode not in ('none', 'cgst_sgst', 'igst') then
    raise exception 'Invalid invoice tax mode.';
  end if;
  if v_tax_mode <> 'none' then
    v_tax_rate := least(100, greatest(0, coalesce((p_metadata ->> 'taxRate')::numeric, 0)));
  end if;
  v_tax_expected := round(round(v_sum, 2) * v_tax_rate / 100, 2);
  if abs(round(coalesce(p_tax, 0), 2) - v_tax_expected) > 0.005 then
    raise exception 'Invoice tax amount does not match the subtotal and tax rate.';
  end if;
  if abs(round(coalesce(p_total, 0), 2) - round(round(v_sum, 2) + v_tax_expected, 2)) > 0.005 then
    raise exception 'Invoice total does not match subtotal plus tax.';
  end if;
end;
$$;

revoke all on function public.cloud_validate_invoice_totals(bigint, jsonb, jsonb, numeric, numeric, numeric) from public, anon, authenticated;

-- Creates a draft invoice. Auto-numbering uses the proven collision-skipping
-- allocator in the same transaction; if the insert fails the sequence update
-- rolls back with it. `auditAction` is 'created' (normal create) or
-- 'duplicated' (with source details in `auditExtra`).
create or replace function public.cloud_create_invoice(p_payload jsonb, p_items jsonb, p_auto_number boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_advocate_id bigint;
  v_company_id bigint;
  v_template_id bigint;
  v_invoice_date date;
  v_invoice_number text;
  v_audit_action text;
  v_subtotal numeric;
  v_tax numeric;
  v_total numeric;
  v_metadata jsonb;
  v_id bigint;
  v_item_count integer;
  v_audit_new jsonb;
begin
  v_actor := public.cloud_require_member();
  v_advocate_id := (p_payload ->> 'advocateId')::bigint;
  v_company_id := (p_payload ->> 'companyId')::bigint;
  v_template_id := (p_payload ->> 'templateId')::bigint;
  if v_advocate_id is null or v_company_id is null or v_template_id is null then
    raise exception 'Advocate, company and template are required.';
  end if;
  v_invoice_date := (p_payload ->> 'invoiceDate')::date;
  if v_invoice_date is null then raise exception 'Invoice date is required.'; end if;
  perform public.cloud_validate_invoice_refs(v_advocate_id, v_company_id, v_template_id);

  if coalesce(p_auto_number, false) then
    v_invoice_number := public.allocate_invoice_number(v_advocate_id, v_company_id, v_invoice_date);
  else
    v_invoice_number := public.cloud_validate_manual_invoice_number(p_payload ->> 'invoiceNumber', null);
  end if;

  v_audit_action := coalesce(nullif(p_payload ->> 'auditAction', ''), 'created');
  if v_audit_action not in ('created', 'duplicated') then
    raise exception 'Invalid invoice audit action.';
  end if;
  v_subtotal := round(coalesce((p_payload ->> 'subtotal')::numeric, 0), 2);
  v_tax := round(coalesce((p_payload ->> 'taxAmount')::numeric, 0), 2);
  v_total := round(coalesce((p_payload ->> 'totalAmount')::numeric, 0), 2);
  v_metadata := coalesce(p_payload -> 'metadata', '{}'::jsonb);
  perform public.cloud_validate_invoice_totals(v_template_id, v_metadata, p_items, v_subtotal, v_tax, v_total);

  insert into public.invoices (
    invoice_number, advocate_id, company_id, template_id, invoice_date, billing_period,
    reference_number, subtotal, tax_amount, total_amount, amount_received, document_status,
    payment_status, notes, metadata, snapshot_json, is_sample, created_at, updated_at
  ) values (
    v_invoice_number,
    v_advocate_id,
    v_company_id,
    v_template_id,
    v_invoice_date,
    coalesce(p_payload ->> 'billingPeriod', ''),
    coalesce(p_payload ->> 'referenceNumber', ''),
    v_subtotal,
    v_tax,
    v_total,
    0,
    'draft',
    'unpaid',
    coalesce(p_payload ->> 'notes', ''),
    v_metadata,
    coalesce(p_payload -> 'snapshot', '{}'::jsonb),
    false,
    now(),
    now()
  ) returning id into v_id;

  v_item_count := public.cloud_insert_invoice_items(v_id, p_items);

  if v_audit_action = 'duplicated' then
    v_audit_new := coalesce(p_payload -> 'auditExtra', '{}'::jsonb)
      || jsonb_build_object('invoiceNumber', v_invoice_number, 'documentStatus', 'draft');
  else
    v_audit_new := jsonb_build_object(
      'invoiceNumber', v_invoice_number,
      'documentStatus', 'draft',
      'totalAmount', v_total,
      'itemCount', v_item_count
    );
  end if;
  insert into public.invoice_audit_logs (
    invoice_id, action, previous_value, new_value, created_at, actor_firebase_uid, source
  ) values (
    v_id, v_audit_action, null, v_audit_new, now(), v_actor, 'app'
  );
  return jsonb_build_object('id', v_id, 'invoiceNumber', v_invoice_number);
end;
$$;

create or replace function public.cloud_update_invoice(p_id bigint, p_payload jsonb, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_existing_number text;
  v_existing_advocate bigint;
  v_existing_company bigint;
  v_existing_total numeric;
  v_existing_received numeric;
  v_existing_status text;
  v_existing_payment_status text;
  v_existing_item_count integer;
  v_advocate_id bigint;
  v_company_id bigint;
  v_template_id bigint;
  v_invoice_date date;
  v_number text;
  v_manual_number text;
  v_subtotal numeric;
  v_tax numeric;
  v_total numeric;
  v_payment_status text;
  v_metadata jsonb;
  v_item_count integer;
  v_previous jsonb;
  v_audit_new jsonb;
  v_action text;
begin
  v_actor := public.cloud_require_member();
  select invoice_number, advocate_id, company_id, total_amount, amount_received, document_status, payment_status
    into v_existing_number, v_existing_advocate, v_existing_company, v_existing_total,
         v_existing_received, v_existing_status, v_existing_payment_status
    from public.invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v_existing_status = 'cancelled' then
    raise exception 'Cancelled invoices cannot be edited. Duplicate the invoice to create a new draft instead.';
  end if;
  select count(*) into v_existing_item_count from public.invoice_items where invoice_id = p_id;

  v_advocate_id := (p_payload ->> 'advocateId')::bigint;
  v_company_id := (p_payload ->> 'companyId')::bigint;
  v_template_id := (p_payload ->> 'templateId')::bigint;
  if v_advocate_id is null or v_company_id is null or v_template_id is null then
    raise exception 'Advocate, company and template are required.';
  end if;
  v_invoice_date := (p_payload ->> 'invoiceDate')::date;
  if v_invoice_date is null then raise exception 'Invoice date is required.'; end if;
  perform public.cloud_validate_invoice_refs(v_advocate_id, v_company_id, v_template_id);

  v_subtotal := round(coalesce((p_payload ->> 'subtotal')::numeric, 0), 2);
  v_tax := round(coalesce((p_payload ->> 'taxAmount')::numeric, 0), 2);
  v_total := round(coalesce((p_payload ->> 'totalAmount')::numeric, 0), 2);
  if v_existing_received > 0.005 and v_total + 0.005 < v_existing_received then
    raise exception 'The revised total cannot be less than the amount already received (%). Mark the invoice unpaid or adjust the receipt first.',
      to_char(v_existing_received, 'FM999999990.00');
  end if;

  -- A null `manualNumber` means keep the existing number (autoNumber=true).
  v_manual_number := p_payload ->> 'manualNumber';
  if v_manual_number is null then
    v_number := v_existing_number;
  else
    v_number := public.cloud_validate_manual_invoice_number(v_manual_number, p_id);
  end if;

  v_payment_status := case
    when v_existing_received <= 0 then 'unpaid'
    when v_existing_received + 0.005 >= v_total then 'paid'
    else 'partially_paid'
  end;
  v_metadata := coalesce(p_payload -> 'metadata', '{}'::jsonb);
  perform public.cloud_validate_invoice_totals(v_template_id, v_metadata, p_items, v_subtotal, v_tax, v_total);

  update public.invoices
     set invoice_number = v_number,
         advocate_id = v_advocate_id,
         company_id = v_company_id,
         template_id = v_template_id,
         invoice_date = v_invoice_date,
         billing_period = coalesce(p_payload ->> 'billingPeriod', ''),
         reference_number = coalesce(p_payload ->> 'referenceNumber', ''),
         subtotal = v_subtotal,
         tax_amount = v_tax,
         total_amount = v_total,
         notes = coalesce(p_payload ->> 'notes', ''),
         payment_status = v_payment_status,
         metadata = v_metadata,
         snapshot_json = coalesce(p_payload -> 'snapshot', '{}'::jsonb),
         updated_at = now()
   where id = p_id;

  delete from public.invoice_items where invoice_id = p_id;
  v_item_count := public.cloud_insert_invoice_items(p_id, p_items);

  v_previous := jsonb_build_object(
    'invoiceNumber', v_existing_number,
    'advocateId', v_existing_advocate,
    'companyId', v_existing_company,
    'totalAmount', v_existing_total,
    'itemCount', v_existing_item_count,
    'documentStatus', v_existing_status,
    'amountReceived', v_existing_received,
    'paymentStatus', v_existing_payment_status
  );
  v_audit_new := jsonb_build_object(
    'invoiceNumber', v_number,
    'advocateId', v_advocate_id,
    'companyId', v_company_id,
    'totalAmount', v_total,
    'itemCount', v_item_count,
    'documentStatus', v_existing_status,
    'amountReceived', v_existing_received,
    'paymentStatus', v_payment_status
  );
  v_action := case when v_existing_status = 'finalized' then 'revised' else 'updated' end;
  insert into public.invoice_audit_logs (
    invoice_id, action, previous_value, new_value, created_at, actor_firebase_uid, source
  ) values (p_id, v_action, v_previous, v_audit_new, now(), v_actor, 'app');
  return jsonb_build_object('id', p_id, 'invoiceNumber', v_number);
end;
$$;

create or replace function public.cloud_finalize_invoice(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_status text;
  v_number text;
  v_total numeric;
begin
  v_actor := public.cloud_require_member();
  select document_status, invoice_number, total_amount
    into v_status, v_number, v_total
    from public.invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v_status <> 'draft' then raise exception 'Only draft invoices can be finalized.'; end if;
  update public.invoices set document_status = 'finalized', updated_at = now() where id = p_id;
  insert into public.invoice_audit_logs (
    invoice_id, action, previous_value, new_value, created_at, actor_firebase_uid, source
  ) values (
    p_id,
    'finalized',
    jsonb_build_object('documentStatus', 'draft'),
    jsonb_build_object('documentStatus', 'finalized', 'invoiceNumber', v_number, 'totalAmount', v_total),
    now(),
    v_actor,
    'app'
  );
  return jsonb_build_object('id', p_id);
end;
$$;

create or replace function public.cloud_cancel_invoice(p_id bigint, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_status text;
  v_reason text;
begin
  v_actor := public.cloud_require_member();
  select document_status into v_status from public.invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v_status = 'cancelled' then raise exception 'This invoice is already cancelled.'; end if;
  v_reason := btrim(coalesce(p_reason, ''));
  if length(v_reason) > 500 then raise exception 'Cancellation reason is too long.'; end if;
  update public.invoices set document_status = 'cancelled', updated_at = now() where id = p_id;
  insert into public.invoice_audit_logs (
    invoice_id, action, previous_value, new_value, created_at, actor_firebase_uid, source
  ) values (
    p_id,
    'cancelled',
    jsonb_build_object('documentStatus', v_status),
    jsonb_build_object('documentStatus', 'cancelled', 'reason', coalesce(nullif(v_reason, ''), 'No reason provided')),
    now(),
    v_actor,
    'app'
  );
  return jsonb_build_object('id', p_id);
end;
$$;

create or replace function public.cloud_record_invoice_payment(p_id bigint, p_amount numeric, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_status text;
  v_total numeric;
  v_received numeric;
  v_payment_status text;
  v_amount numeric;
  v_note text;
  v_remaining numeric;
  v_new_received numeric;
  v_new_status text;
  v_new_value jsonb;
begin
  v_actor := public.cloud_require_member();
  select document_status, total_amount, amount_received, payment_status
    into v_status, v_total, v_received, v_payment_status
    from public.invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v_status = 'draft' then raise exception 'Finalize the invoice before recording payments.'; end if;
  if v_status = 'cancelled' then raise exception 'Payments cannot be changed on a cancelled invoice.'; end if;
  v_amount := round(coalesce(p_amount, 0), 2);
  if v_amount < 0.01 then raise exception 'Payment amount must be greater than zero.'; end if;
  v_note := btrim(coalesce(p_note, ''));
  if length(v_note) > 500 then raise exception 'Payment note is too long.'; end if;
  v_remaining := round(v_total - v_received, 2);
  if v_remaining <= 0 then raise exception 'This invoice is already fully paid.'; end if;
  if v_amount > v_remaining + 0.005 then
    raise exception 'Payment exceeds the outstanding balance of %.', to_char(v_remaining, 'FM999999990.00');
  end if;
  v_new_received := least(v_total, round(v_received + v_amount, 2));
  v_new_status := case
    when v_new_received + 0.005 >= v_total then 'paid'
    when v_new_received <= 0 then 'unpaid'
    else 'partially_paid'
  end;
  update public.invoices
     set amount_received = v_new_received,
         payment_status = v_new_status,
         updated_at = now()
   where id = p_id;
  v_new_value := jsonb_build_object('amountReceived', v_new_received, 'paymentStatus', v_new_status)
    || case when v_note <> '' then jsonb_build_object('note', v_note) else '{}'::jsonb end
    || jsonb_build_object('paymentAmount', v_amount);
  insert into public.invoice_audit_logs (
    invoice_id, action, previous_value, new_value, created_at, actor_firebase_uid, source
  ) values (
    p_id,
    'payment_recorded',
    jsonb_build_object('amountReceived', v_received, 'paymentStatus', v_payment_status),
    v_new_value,
    now(),
    v_actor,
    'app'
  );
  return jsonb_build_object('id', p_id);
end;
$$;

create or replace function public.cloud_mark_invoice_paid(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_status text;
  v_total numeric;
  v_received numeric;
  v_payment_status text;
begin
  v_actor := public.cloud_require_member();
  select document_status, total_amount, amount_received, payment_status
    into v_status, v_total, v_received, v_payment_status
    from public.invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v_status = 'draft' then raise exception 'Finalize the invoice before recording payments.'; end if;
  if v_status = 'cancelled' then raise exception 'Payments cannot be changed on a cancelled invoice.'; end if;
  if v_payment_status = 'paid' and v_received = v_total then
    return jsonb_build_object('id', p_id);
  end if;
  update public.invoices
     set amount_received = v_total, payment_status = 'paid', updated_at = now()
   where id = p_id;
  insert into public.invoice_audit_logs (
    invoice_id, action, previous_value, new_value, created_at, actor_firebase_uid, source
  ) values (
    p_id,
    'marked_paid',
    jsonb_build_object('amountReceived', v_received, 'paymentStatus', v_payment_status),
    jsonb_build_object('amountReceived', v_total, 'paymentStatus', 'paid'),
    now(),
    v_actor,
    'app'
  );
  return jsonb_build_object('id', p_id);
end;
$$;

create or replace function public.cloud_mark_invoice_unpaid(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_status text;
  v_received numeric;
  v_payment_status text;
begin
  v_actor := public.cloud_require_member();
  select document_status, amount_received, payment_status
    into v_status, v_received, v_payment_status
    from public.invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if v_status = 'draft' then raise exception 'Finalize the invoice before recording payments.'; end if;
  if v_status = 'cancelled' then raise exception 'Payments cannot be changed on a cancelled invoice.'; end if;
  if v_received = 0 and v_payment_status = 'unpaid' then
    return jsonb_build_object('id', p_id);
  end if;
  update public.invoices
     set amount_received = 0, payment_status = 'unpaid', updated_at = now()
   where id = p_id;
  insert into public.invoice_audit_logs (
    invoice_id, action, previous_value, new_value, created_at, actor_firebase_uid, source
  ) values (
    p_id,
    'marked_unpaid',
    jsonb_build_object('amountReceived', v_received, 'paymentStatus', v_payment_status),
    jsonb_build_object('amountReceived', 0, 'paymentStatus', 'unpaid'),
    now(),
    v_actor,
    'app'
  );
  return jsonb_build_object('id', p_id);
end;
$$;

-- Records metadata for a browser-generated current PDF after the immutable
-- object has been uploaded to the private invoice-pdfs bucket. Historical
-- artifacts are inserted directly by server-side migration tooling.
create or replace function public.cloud_register_pdf_artifact(
  p_invoice_id bigint,
  p_storage_path text,
  p_sha256 text,
  p_size_bytes bigint,
  p_page_count integer,
  p_exported_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_id bigint;
begin
  v_actor := public.cloud_require_member();
  if not exists (select 1 from public.invoices where id = p_invoice_id) then
    raise exception 'Invoice not found.';
  end if;
  if p_storage_path is null
     or p_storage_path !~ ('^advocatedesk/invoices/' || p_invoice_id::text || '/current/[0-9]+-[0-9a-f]{64}\.pdf$') then
    raise exception 'Invalid current-PDF storage path.';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid PDF SHA-256 digest.';
  end if;
  if p_size_bytes is null or p_size_bytes < 0 then
    raise exception 'Invalid PDF size.';
  end if;
  if p_page_count is not null and p_page_count <= 0 then
    raise exception 'Invalid PDF page count.';
  end if;
  if not exists (
    select 1 from storage.objects o
     where o.bucket_id = 'invoice-pdfs' and o.name = p_storage_path
  ) then
    raise exception 'Uploaded PDF object was not found in private storage.';
  end if;
  insert into public.invoice_pdf_artifacts (
    invoice_id, bucket_id, storage_path, sha256, size_bytes, page_count, kind,
    exported_at, created_at, created_by_firebase_uid, source
  ) values (
    p_invoice_id, 'invoice-pdfs', p_storage_path, p_sha256, p_size_bytes, p_page_count,
    'current_generated', coalesce(p_exported_at, now()), now(), v_actor, 'app'
  )
  on conflict (storage_path) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.invoice_pdf_artifacts where storage_path = p_storage_path;
    return jsonb_build_object('id', v_id, 'alreadyRegistered', true);
  end if;
  insert into public.invoice_audit_logs (
    invoice_id, action, previous_value, new_value, created_at, actor_firebase_uid, source
  ) values (
    p_invoice_id,
    'pdf_exported',
    null,
    jsonb_build_object('path', p_storage_path, 'sha256', p_sha256, 'kind', 'current_generated'),
    now(),
    v_actor,
    'app'
  );
  return jsonb_build_object('id', v_id, 'alreadyRegistered', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------------

create or replace function public.cloud_create_expense(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_title text;
  v_category text;
  v_expense_date date;
  v_amount numeric;
  v_advocate_id bigint;
  v_id bigint;
begin
  v_actor := public.cloud_require_member();
  v_title := btrim(coalesce(p_payload ->> 'title', ''));
  v_category := btrim(coalesce(p_payload ->> 'category', ''));
  if v_title = '' then raise exception 'Expense title is required.'; end if;
  if length(v_title) > 200 then raise exception 'Expense title is too long.'; end if;
  if v_category = '' then raise exception 'Category is required.'; end if;
  if length(v_category) > 100 then raise exception 'Category is too long.'; end if;
  v_expense_date := (p_payload ->> 'expenseDate')::date;
  if v_expense_date is null then raise exception 'Expense date is required.'; end if;
  v_amount := round(coalesce((p_payload ->> 'amount')::numeric, 0), 2);
  if v_amount < 0.01 then raise exception 'Amount must be greater than zero.'; end if;
  v_advocate_id := nullif(p_payload ->> 'advocateId', '')::bigint;
  if v_advocate_id is not null and not exists (select 1 from public.advocates where id = v_advocate_id) then
    raise exception 'Selected advocate was not found.';
  end if;
  insert into public.expenses (
    title, category, expense_date, amount, payment_method, description, advocate_id, status, created_at, updated_at
  ) values (
    v_title, v_category, v_expense_date, v_amount,
    btrim(coalesce(p_payload ->> 'paymentMethod', '')),
    btrim(coalesce(p_payload ->> 'description', '')),
    v_advocate_id, 'active', now(), now()
  ) returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.cloud_update_expense(p_id bigint, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_status text;
  v_title text;
  v_category text;
  v_expense_date date;
  v_amount numeric;
  v_advocate_id bigint;
begin
  v_actor := public.cloud_require_member();
  select status into v_status from public.expenses where id = p_id for update;
  if not found then raise exception 'Expense not found.'; end if;
  if v_status = 'cancelled' then
    raise exception 'Cancelled expenses cannot be edited. Restore the expense first.';
  end if;
  v_title := btrim(coalesce(p_payload ->> 'title', ''));
  v_category := btrim(coalesce(p_payload ->> 'category', ''));
  if v_title = '' then raise exception 'Expense title is required.'; end if;
  if length(v_title) > 200 then raise exception 'Expense title is too long.'; end if;
  if v_category = '' then raise exception 'Category is required.'; end if;
  if length(v_category) > 100 then raise exception 'Category is too long.'; end if;
  v_expense_date := (p_payload ->> 'expenseDate')::date;
  if v_expense_date is null then raise exception 'Expense date is required.'; end if;
  v_amount := round(coalesce((p_payload ->> 'amount')::numeric, 0), 2);
  if v_amount < 0.01 then raise exception 'Amount must be greater than zero.'; end if;
  v_advocate_id := nullif(p_payload ->> 'advocateId', '')::bigint;
  if v_advocate_id is not null and not exists (select 1 from public.advocates where id = v_advocate_id) then
    raise exception 'Selected advocate was not found.';
  end if;
  update public.expenses
     set title = v_title,
         category = v_category,
         expense_date = v_expense_date,
         amount = v_amount,
         payment_method = btrim(coalesce(p_payload ->> 'paymentMethod', '')),
         description = btrim(coalesce(p_payload ->> 'description', '')),
         advocate_id = v_advocate_id,
         updated_at = now()
   where id = p_id;
  return jsonb_build_object('id', p_id);
end;
$$;

create or replace function public.cloud_cancel_expense(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_status text;
begin
  v_actor := public.cloud_require_member();
  select status into v_status from public.expenses where id = p_id for update;
  if not found then raise exception 'Expense not found.'; end if;
  if v_status = 'cancelled' then return jsonb_build_object('id', p_id); end if;
  update public.expenses set status = 'cancelled', updated_at = now() where id = p_id;
  return jsonb_build_object('id', p_id);
end;
$$;

create or replace function public.cloud_restore_expense(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_status text;
begin
  v_actor := public.cloud_require_member();
  select status into v_status from public.expenses where id = p_id for update;
  if not found then raise exception 'Expense not found.'; end if;
  if v_status = 'active' then return jsonb_build_object('id', p_id); end if;
  update public.expenses set status = 'active', updated_at = now() where id = p_id;
  return jsonb_build_object('id', p_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Settings (cloud-eligible sections only; local-only keys are rejected)
-- ---------------------------------------------------------------------------

create or replace function public.cloud_update_settings(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
  v_key text;
begin
  v_actor := public.cloud_require_member();
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or p_payload = '{}'::jsonb then
    raise exception 'No settings changes were supplied.';
  end if;
  for v_key in select jsonb_object_keys(p_payload) loop
    if v_key not in ('general', 'numbering', 'invoice', 'bank') then
      raise exception 'This settings section cannot be stored in the cloud workspace.';
    end if;
    if jsonb_typeof(p_payload -> v_key) <> 'object' then
      raise exception 'Invalid settings section: %.', v_key;
    end if;
    insert into public.settings (key, value, updated_at)
    values (v_key, p_payload -> v_key, now())
    on conflict (key) do update
      set value = excluded.value,
          updated_at = excluded.updated_at;
  end loop;
  return jsonb_build_object('updatedKeys', (select jsonb_agg(k) from jsonb_object_keys(p_payload) k));
end;
$$;

-- ---------------------------------------------------------------------------
-- Execute grants (authenticated only; no anon or service_role ambiguity)
-- ---------------------------------------------------------------------------

revoke all on function public.cloud_check_access() from public, anon, authenticated;
revoke all on function public.cloud_create_advocate(jsonb) from public, anon, authenticated;
revoke all on function public.cloud_update_advocate(bigint, jsonb) from public, anon, authenticated;
revoke all on function public.cloud_toggle_advocate_status(bigint) from public, anon, authenticated;
revoke all on function public.cloud_save_company(bigint, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.cloud_toggle_company_status(bigint) from public, anon, authenticated;
revoke all on function public.cloud_create_invoice(jsonb, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.cloud_update_invoice(bigint, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.cloud_finalize_invoice(bigint) from public, anon, authenticated;
revoke all on function public.cloud_cancel_invoice(bigint, text) from public, anon, authenticated;
revoke all on function public.cloud_record_invoice_payment(bigint, numeric, text) from public, anon, authenticated;
revoke all on function public.cloud_mark_invoice_paid(bigint) from public, anon, authenticated;
revoke all on function public.cloud_mark_invoice_unpaid(bigint) from public, anon, authenticated;
revoke all on function public.cloud_register_pdf_artifact(bigint, text, text, bigint, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.cloud_create_expense(jsonb) from public, anon, authenticated;
revoke all on function public.cloud_update_expense(bigint, jsonb) from public, anon, authenticated;
revoke all on function public.cloud_cancel_expense(bigint) from public, anon, authenticated;
revoke all on function public.cloud_restore_expense(bigint) from public, anon, authenticated;
revoke all on function public.cloud_update_settings(jsonb) from public, anon, authenticated;

grant execute on function public.cloud_check_access() to authenticated;
grant execute on function public.cloud_create_advocate(jsonb) to authenticated;
grant execute on function public.cloud_update_advocate(bigint, jsonb) to authenticated;
grant execute on function public.cloud_toggle_advocate_status(bigint) to authenticated;
grant execute on function public.cloud_save_company(bigint, jsonb, jsonb) to authenticated;
grant execute on function public.cloud_toggle_company_status(bigint) to authenticated;
grant execute on function public.cloud_create_invoice(jsonb, jsonb, boolean) to authenticated;
grant execute on function public.cloud_update_invoice(bigint, jsonb, jsonb) to authenticated;
grant execute on function public.cloud_finalize_invoice(bigint) to authenticated;
grant execute on function public.cloud_cancel_invoice(bigint, text) to authenticated;
grant execute on function public.cloud_record_invoice_payment(bigint, numeric, text) to authenticated;
grant execute on function public.cloud_mark_invoice_paid(bigint) to authenticated;
grant execute on function public.cloud_mark_invoice_unpaid(bigint) to authenticated;
grant execute on function public.cloud_register_pdf_artifact(bigint, text, text, bigint, integer, timestamptz) to authenticated;
grant execute on function public.cloud_create_expense(jsonb) to authenticated;
grant execute on function public.cloud_update_expense(bigint, jsonb) to authenticated;
grant execute on function public.cloud_cancel_expense(bigint) to authenticated;
grant execute on function public.cloud_restore_expense(bigint) to authenticated;
grant execute on function public.cloud_update_settings(jsonb) to authenticated;
