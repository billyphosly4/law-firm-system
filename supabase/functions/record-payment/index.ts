import { json, preflight, requireString } from '../_shared/http.ts';
import { createAdminClient, createUserClient } from '../_shared/supabase.ts';
import { writeAudit } from '../_shared/audit.ts';

type UserClient = ReturnType<typeof createUserClient>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PAYMENT_METHODS = new Set([
  'cash',
  'check',
  'bank_transfer',
  'card_terminal',
  'other',
]);

interface InvoiceRow {
  id: string;
  firm_id: string;
  number: string;
  status: 'draft' | 'sent' | 'paid' | 'void';
  total_cents: number;
  currency: string;
  paid_at: string | null;
}

interface PaymentRow {
  id: string;
  firm_id: string;
  invoice_id: string | null;
  amount_cents: number;
  currency: string;
  status: string;
  provider: string;
  idempotency_key: string | null;
  paid_at: string | null;
  created_at: string;
}

interface RequestBody {
  invoiceId: string;
  amountCents: number;
  method: string;
  reference: string | null;
  paidAt: string;
  idempotencyKey: string | null;
}

class PaymentError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentError';
  }
}

function parseBody(body: Record<string, unknown>): RequestBody {
  const invoiceId = requireString(body.invoiceId, 'invoiceId');
  if (!UUID_PATTERN.test(invoiceId)) {
    throw new PaymentError(400, 'invalid_request', 'invoiceId must be a UUID');
  }

  if (
    typeof body.amountCents !== 'number' ||
    !Number.isInteger(body.amountCents) ||
    body.amountCents <= 0
  ) {
    throw new PaymentError(
      400,
      'invalid_request',
      'amountCents must be a positive whole number of cents',
    );
  }

  const method = requireString(body.method, 'method').toLowerCase();
  if (!PAYMENT_METHODS.has(method)) {
    throw new PaymentError(400, 'invalid_request', 'Unsupported payment method');
  }

  const reference =
    body.reference === undefined || body.reference === null
      ? null
      : requireString(body.reference, 'reference');
  if (reference && reference.length > 120) {
    throw new PaymentError(400, 'invalid_request', 'reference is too long');
  }

  const paidAtRaw =
    body.paidAt === undefined || body.paidAt === null
      ? new Date().toISOString()
      : requireString(body.paidAt, 'paidAt');
  const paidAt = new Date(paidAtRaw);
  if (Number.isNaN(paidAt.getTime())) {
    throw new PaymentError(400, 'invalid_request', 'paidAt is not a valid date');
  }
  if (paidAt.getTime() > Date.now() + 5 * 60 * 1000) {
    throw new PaymentError(400, 'invalid_request', 'paidAt cannot be in the future');
  }

  let idempotencyKey: string | null = null;
  if (body.idempotencyKey !== undefined && body.idempotencyKey !== null) {
    idempotencyKey = requireString(body.idempotencyKey, 'idempotencyKey');
    if (idempotencyKey.length > 120 || !/^[A-Za-z0-9_.:-]+$/.test(idempotencyKey)) {
      throw new PaymentError(400, 'invalid_request', 'idempotencyKey is invalid');
    }
  }

  return {
    invoiceId,
    amountCents: body.amountCents,
    method,
    reference,
    paidAt: paidAt.toISOString(),
    idempotencyKey,
  };
}

async function hasPermission(
  client: UserClient,
  firmId: string,
  permission: string,
): Promise<boolean> {
  const { data, error } = await client.rpc('has_firm_permission', {
    target_firm_id: firmId,
    target_permission: permission,
  });
  if (error) {
    console.error('[record-payment] permission check failed', { code: error.code });
    throw new PaymentError(500, 'internal_error', 'Could not verify permissions');
  }
  return data === true;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed', code: 'invalid_request' }, 405);
  }

  const authorization = req.headers.get('Authorization');
  if (!authorization) {
    return json({ error: 'Missing Authorization header', code: 'unauthorized' }, 401);
  }

  const accessToken = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!accessToken) {
    return json({ error: 'Missing bearer token', code: 'unauthorized' }, 401);
  }

  const client = createUserClient(authorization);
  const {
    data: { user },
    error: authError,
  } = await client.auth.getUser(accessToken);

  if (authError || !user) {
    return json({ error: 'Invalid session', code: 'unauthorized' }, 401);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'Invalid JSON body', code: 'invalid_request' }, 400);
  }

  let input: RequestBody;
  try {
    input = parseBody(body);
  } catch (error) {
    if (error instanceof PaymentError) {
      return json({ error: error.message, code: error.code }, error.status);
    }
    return json({ error: 'Invalid request', code: 'invalid_request' }, 400);
  }

  // RLS on invoices decides whether this caller can even see the invoice.
  const { data: invoiceData, error: invoiceError } = await client
    .from('invoices')
    .select('id, firm_id, number, status, total_cents, currency, paid_at')
    .eq('id', input.invoiceId)
    .maybeSingle();

  if (invoiceError) {
    console.error('[record-payment] invoice lookup failed', { code: invoiceError.code });
    return json({ error: 'Could not load the invoice', code: 'internal_error' }, 500);
  }

  const invoice = invoiceData as InvoiceRow | null;
  if (!invoice) {
    return json({ error: 'Invoice not found', code: 'not_found' }, 404);
  }
  if (invoice.status === 'void') {
    return json({ error: 'This invoice is void', code: 'invalid_request' }, 409);
  }

  if (!(await hasPermission(client, invoice.firm_id, 'billing.manage'))) {
    return json(
      { error: 'You do not have permission to record payments', code: 'forbidden' },
      403,
    );
  }

  const admin = createAdminClient();

  // Idempotent replay: return the payment created by the first request.
  if (input.idempotencyKey) {
    const { data: existing, error: existingError } = await admin
      .from('payments')
      .select(
        'id, firm_id, invoice_id, amount_cents, currency, status, provider, idempotency_key, paid_at, created_at',
      )
      .eq('provider', 'manual')
      .eq('idempotency_key', input.idempotencyKey)
      .maybeSingle();

    if (existingError) {
      console.error('[record-payment] idempotency lookup failed', {
        code: existingError.code,
      });
      return json({ error: 'Could not verify the payment', code: 'internal_error' }, 500);
    }
    if (existing) {
      return json({
        payment: existing as PaymentRow,
        duplicate: true,
        invoiceStatus: invoice.status,
      });
    }
  }

  // Sum already-settled payments under the caller's RLS. The service role is
  // only used for the write after this authorization step.
  const { data: settled, error: settledError } = await client
    .from('payments')
    .select('amount_cents')
    .eq('invoice_id', invoice.id)
    .eq('status', 'succeeded');

  if (settledError) {
    console.error('[record-payment] payment total lookup failed', {
      code: settledError.code,
    });
    return json({ error: 'Could not load recorded payments', code: 'internal_error' }, 500);
  }

  const paidCents = (settled ?? []).reduce(
    (total, row) => total + Number((row as { amount_cents: number }).amount_cents),
    0,
  );
  const remainingCents = Math.max(invoice.total_cents - paidCents, 0);

  if (remainingCents === 0 || invoice.status === 'paid') {
    return json({ error: 'This invoice is already paid', code: 'invalid_request' }, 409);
  }
  if (input.amountCents > remainingCents) {
    return json(
      {
        error: `Payment exceeds the remaining balance of ${remainingCents} cents`,
        code: 'invalid_request',
      },
      409,
    );
  }

  const descriptionParts = [input.method.replace(/_/g, ' ')];
  if (input.reference) descriptionParts.push(input.reference);

  const { data: inserted, error: insertError } = await admin
    .from('payments')
    .insert({
      firm_id: invoice.firm_id,
      invoice_id: invoice.id,
      amount_cents: input.amountCents,
      currency: invoice.currency,
      status: 'succeeded',
      provider: 'manual',
      idempotency_key: input.idempotencyKey,
      description: descriptionParts.join(' — ').slice(0, 240),
      paid_at: input.paidAt,
      created_by: user.id,
      metadata: {
        method: input.method,
        reference: input.reference,
        surface: 'edge.record-payment',
      },
    })
    .select(
      'id, firm_id, invoice_id, amount_cents, currency, status, provider, idempotency_key, paid_at, created_at',
    )
    .single();

  if (insertError || !inserted) {
    if (insertError?.code === '23505' && input.idempotencyKey) {
      const { data: existing } = await admin
        .from('payments')
        .select(
          'id, firm_id, invoice_id, amount_cents, currency, status, provider, idempotency_key, paid_at, created_at',
        )
        .eq('provider', 'manual')
        .eq('idempotency_key', input.idempotencyKey)
        .maybeSingle();
      if (existing) {
        return json({ payment: existing as PaymentRow, duplicate: true });
      }
    }

    console.error('[record-payment] insert failed', { code: insertError?.code ?? 'unknown' });
    return json({ error: 'Could not record the payment', code: 'metadata_error' }, 500);
  }

  const totalPaidCents = paidCents + input.amountCents;
  const fullyPaid = totalPaidCents >= invoice.total_cents;
  const invoiceStatus = fullyPaid ? 'paid' : invoice.status;

  if (fullyPaid) {
    const { error: updateError } = await admin
      .from('invoices')
      .update({ status: 'paid', paid_at: input.paidAt })
      .eq('id', invoice.id)
      .eq('firm_id', invoice.firm_id);

    if (updateError) {
      console.error('[record-payment] invoice update failed', { code: updateError.code });
      return json({ error: 'Payment saved but the invoice could not be settled', code: 'metadata_error' }, 500);
    }
  }

  await writeAudit({
    firmId: invoice.firm_id,
    actorId: user.id,
    action: 'payment.recorded',
    entityType: 'invoice',
    entityId: invoice.id,
    metadata: {
      surface: 'edge.record-payment',
      method: input.method,
      amount_cents: input.amountCents,
      currency: invoice.currency,
      fully_paid: fullyPaid,
    },
  });

  return json(
    {
      payment: inserted as PaymentRow,
      duplicate: false,
      invoiceStatus,
      amountPaidCents: totalPaidCents,
      remainingCents: Math.max(invoice.total_cents - totalPaidCents, 0),
    },
    201,
  );
});
