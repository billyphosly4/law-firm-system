import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  MEMBER_STATUSES,
  PLAN_TIERS,
  ROLE_LABELS,
  YEARLY_SAVINGS_LABEL,
  formatMoney,
  formatPlanPrice,
  planKeyFor,
  subscriptionBanner,
  tierFromPlanKey,
  type BillingInterval,
  type MemberRole,
  type MemberStatus,
} from '@lexflow/shared';
import {
  useAuditLogs,
  useInviteMember,
  useOwnProfile,
  usePlans,
  useRemoveFirmMember,
  useRoles,
  useStartSubscriptionCheckout,
  useUpdateFirm,
  useUpdateFirmMember,
  useUpdateProfile,
} from '../../hooks/usePractice';
import { formatDate, formatDateTime, humanFileSize, messageForError } from '../../lib/format';
import { useWorkspace } from '../../lib/workspace';
import { Icon } from '../Icon';
import {
  Avatar,
  Badge,
  Button,
  Card,
  ErrorNotice,
  Field,
  IconButton,
  LoadingBlock,
  SectionHeader,
  Select,
  TextInput,
} from '../ui';
import { UsageMeter } from '../workspace';

type InvitableRole = Exclude<MemberRole, 'owner'>;

const INVITABLE_ROLES: InvitableRole[] = ['admin', 'attorney', 'paralegal', 'staff'];

const STATUS_TONES: Record<MemberStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  active: 'success',
  invited: 'warning',
  suspended: 'danger',
  removed: 'neutral',
};

export function SettingsModule() {
  const {
    can,
    firm,
    roleKey,
    subscription,
    members,
    userId,
    refresh,
  } = useWorkspace();

  const canManageFirm = can('firm.manage');
  const canManageMembers = can('members.manage');
  const canReadAudit = can('audit.read');
  const rolesQuery = useRoles();

  if (!firm) {
    return (
      <Card>
        <div className="p-5 text-sm text-ink-400">No active firm is selected.</div>
      </Card>
    );
  }

  return (
    <div className="animate-rise space-y-5">
      <FirmProfileCard
        firmId={firm.id}
        name={firm.name}
        slug={firm.slug}
        billingEmail={firm.billing_email}
        canManage={canManageFirm}
      />

      <MembersCard
        firmId={firm.id}
        members={members}
        currentUserId={userId}
        isOwner={roleKey === 'owner'}
        canManage={canManageMembers}
        roles={rolesQuery.data ?? []}
        rolesLoading={rolesQuery.isPending}
        onChanged={refresh}
      />

      <PersonalProfileCard userId={userId} />

      <SubscriptionCard
        subscription={subscription}
        roleLabel={roleKey ? (ROLE_LABELS[roleKey] ?? roleKey) : 'Member'}
        canManageBilling={can('billing.manage')}
      />

      {canReadAudit && <AuditLogCard members={members} />}
    </div>
  );
}

function FirmProfileCard({
  firmId,
  name,
  slug,
  billingEmail,
  canManage,
}: {
  firmId: string;
  name: string;
  slug: string | null;
  billingEmail: string | null;
  canManage: boolean;
}) {
  const updateFirm = useUpdateFirm();
  const [firmName, setFirmName] = useState(name);
  const [email, setEmail] = useState(billingEmail ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setFirmName(name);
    setEmail(billingEmail ?? '');
  }, [name, billingEmail]);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setSaved(false);
    if (!firmName.trim()) {
      setError('A firm name is required.');
      return;
    }
    try {
      await updateFirm.mutateAsync({
        firmId,
        patch: {
          name: firmName.trim(),
          billing_email: email.trim() || null,
        },
      });
      setSaved(true);
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  return (
    <Card>
      <SectionHeader
        eyebrow="Firm profile"
        title={name}
        description={
          slug
            ? `Slug: ${slug} · Visible to members of this firm only. Updates require firm.manage.`
            : 'Visible to members of this firm only. Updates require firm.manage.'
        }
        actions={canManage ? undefined : <Badge tone="neutral">Read only</Badge>}
      />
      <form onSubmit={(event) => void submit(event)} className="space-y-3.5 p-5">
        {error && <ErrorNotice message={error} />}
        {saved && (
          <div className="rounded-lg border border-sage-400/25 bg-sage-400/[0.07] px-3.5 py-2.5 text-[11px] text-sage-300">
            Firm profile updated.
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Firm name" htmlFor="firm-name" required>
            <TextInput
              id="firm-name"
              value={firmName}
              onChange={(event) => setFirmName(event.target.value)}
              disabled={!canManage}
              maxLength={200}
              required
            />
          </Field>
          <Field label="Billing email" htmlFor="firm-billing-email">
            <TextInput
              id="firm-billing-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={!canManage}
              placeholder="billing@firm.test"
            />
          </Field>
        </div>
        {canManage && (
          <div className="flex justify-end">
            <Button type="submit" disabled={updateFirm.isPending}>
              {updateFirm.isPending ? 'Saving…' : 'Save firm profile'}
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}

function MembersCard({
  firmId,
  members,
  currentUserId,
  isOwner,
  canManage,
  roles,
  rolesLoading,
  onChanged,
}: {
  firmId: string;
  members: ReturnType<typeof useWorkspace>['members'];
  currentUserId: string;
  isOwner: boolean;
  canManage: boolean;
  roles: Array<{ id: string; key: MemberRole; name: string; level: number }>;
  rolesLoading: boolean;
  onChanged: () => void;
}) {
  const invite = useInviteMember();
  const updateMember = useUpdateFirmMember();
  const removeMember = useRemoveFirmMember();

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<InvitableRole>('attorney');
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const roleById = useMemo(() => new Map(roles.map((row) => [row.id, row])), [roles]);

  async function submitInvite(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError('An email address is required.');
      return;
    }
    try {
      const result = await invite.mutateAsync({
        email: email.trim(),
        role,
        fullName: fullName.trim() || null,
        title: title.trim() || null,
      });
      setNotice(
        result.invited
          ? `Invitation sent to ${result.email}.`
          : `${result.email} already belongs to the firm.`,
      );
      setEmail('');
      setFullName('');
      setTitle('');
      onChanged();
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  function changeRole(memberUserId: string, roleId: string): void {
    updateMember.mutate({
      firmId,
      userId: memberUserId,
      patch: { role_id: roleId },
    });
  }

  function changeStatus(memberUserId: string, status: MemberStatus): void {
    updateMember.mutate({
      firmId,
      userId: memberUserId,
      patch: { status },
    });
  }

  function remove(memberUserId: string, name: string | null): void {
    if (!window.confirm(`Remove ${name ?? 'this member'} from the firm?`)) return;
    removeMember.mutate({ firmId, userId: memberUserId });
  }

  return (
    <Card>
      <SectionHeader
        eyebrow="People & roles"
        title="Firm members"
        description="Roles map to permissions in Postgres. Owner changes are guarded by a database trigger."
        actions={<Badge tone="neutral">{members.length} members</Badge>}
      />

      {canManage && (
        <form
          onSubmit={(event) => void submitInvite(event)}
          className="grid gap-2 border-b border-white/5 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_160px_140px_140px_auto]"
        >
          <Field label="Email">
            <TextInput
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="new.member@firm.test"
              required
            />
          </Field>
          <Field label="Full name">
            <TextInput
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Jordan Hayes"
              maxLength={200}
            />
          </Field>
          <Field label="Role">
            <Select value={role} onChange={(event) => setRole(event.target.value as InvitableRole)}>
              {INVITABLE_ROLES.filter((value) => isOwner || value !== 'admin').map((value) => (
                <option key={value} value={value}>
                  {ROLE_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Title">
            <TextInput
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Associate"
              maxLength={120}
            />
          </Field>
          <div className="flex items-end">
            <Button type="submit" disabled={invite.isPending}>
              <Icon name="plus" className="h-3.5 w-3.5" />
              {invite.isPending ? 'Inviting…' : 'Invite'}
            </Button>
          </div>
        </form>
      )}

      {(error || invite.error || updateMember.error || removeMember.error) && (
        <div className="border-b border-white/5 px-5 py-3">
          <ErrorNotice
            message={messageForError(
              error ?? invite.error ?? updateMember.error ?? removeMember.error,
            )}
          />
        </div>
      )}
      {notice && (
        <div className="border-b border-white/5 px-5 py-3 text-[11px] text-sage-300">{notice}</div>
      )}

      {rolesLoading ? (
        <LoadingBlock label="Loading roles…" />
      ) : (
        <ul className="divide-y divide-white/5">
          {members.map((member) => {
            const memberRole = member.roles ?? roleById.get(member.role_id) ?? null;
            const isSelf = member.user_id === currentUserId;
            return (
              <li key={member.user_id} className="flex items-center gap-3 px-5 py-3">
                <Avatar name={member.profiles?.full_name ?? 'Member'} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium text-ink-100">
                      {member.profiles?.full_name ?? 'Unnamed member'}
                      {isSelf && <span className="ml-1.5 text-[10px] text-ink-500">(you)</span>}
                    </p>
                    <Badge tone={STATUS_TONES[member.status]}>{member.status}</Badge>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-ink-500">
                    {member.title ?? 'No title'} · joined {formatDate(member.joined_at)}
                  </p>
                </div>

                {canManage && (isOwner || memberRole?.key !== 'owner') ? (
                  <div className="flex shrink-0 items-center gap-2">
                    <Select
                      value={member.role_id}
                      onChange={(event) => changeRole(member.user_id, event.target.value)}
                      className="w-36 py-1 text-[11px]"
                      aria-label={`Role for ${member.profiles?.full_name ?? 'member'}`}
                    >
                      {roles
                        .filter((row) => isOwner || row.key !== 'owner')
                        .map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.name}
                          </option>
                        ))}
                    </Select>
                    <Select
                      value={member.status}
                      onChange={(event) =>
                        changeStatus(member.user_id, event.target.value as MemberStatus)
                      }
                      className="w-28 py-1 text-[11px]"
                      aria-label={`Status for ${member.profiles?.full_name ?? 'member'}`}
                    >
                      {MEMBER_STATUSES.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </Select>
                    {!isSelf && (
                      <IconButton
                        name="trash"
                        label={`Remove ${member.profiles?.full_name ?? 'member'}`}
                        onClick={() => remove(member.user_id, member.profiles?.full_name ?? null)}
                        className="hover:text-red-300"
                      />
                    )}
                  </div>
                ) : (
                  <Badge tone="neutral">{memberRole?.name ?? 'Member'}</Badge>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function PersonalProfileCard({ userId }: { userId: string }) {
  const profileQuery = useOwnProfile(userId);
  const updateProfile = useUpdateProfile();

  const [fullName, setFullName] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!profileQuery.data) return;
    setFullName(profileQuery.data.full_name ?? '');
    setTimezone(profileQuery.data.timezone || 'UTC');
  }, [profileQuery.data]);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setSaved(false);
    try {
      await updateProfile.mutateAsync({
        userId,
        patch: {
          full_name: fullName.trim() || null,
          timezone: timezone.trim() || 'UTC',
        },
      });
      setSaved(true);
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  return (
    <Card>
      <SectionHeader
        eyebrow="Your profile"
        title="Personal details"
        description="Your profile is visible to members who share a firm with you."
      />
      {profileQuery.isPending ? (
        <LoadingBlock label="Loading profile…" />
      ) : profileQuery.error ? (
        <div className="p-5">
          <ErrorNotice
            message={messageForError(profileQuery.error)}
            onRetry={() => void profileQuery.refetch()}
          />
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)} className="space-y-3.5 p-5">
          {error && <ErrorNotice message={error} />}
          {saved && (
            <div className="rounded-lg border border-sage-400/25 bg-sage-400/[0.07] px-3.5 py-2.5 text-[11px] text-sage-300">
              Profile updated.
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full name" htmlFor="profile-name">
              <TextInput
                id="profile-name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="Avery Stone"
                maxLength={200}
              />
            </Field>
            <Field label="Timezone" htmlFor="profile-timezone" hint="IANA timezone, e.g. America/Los_Angeles.">
              <TextInput
                id="profile-timezone"
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
                placeholder="UTC"
                maxLength={80}
              />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={updateProfile.isPending}>
              {updateProfile.isPending ? 'Saving…' : 'Save profile'}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function SubscriptionCard({
  subscription,
  roleLabel,
  canManageBilling,
}: {
  subscription: ReturnType<typeof useWorkspace>['subscription'];
  roleLabel: string;
  canManageBilling: boolean;
}) {
  const plansQuery = usePlans();
  const checkout = useStartSubscriptionCheckout();
  const plans = plansQuery.data ?? [];
  const [interval, setInterval] = useState<BillingInterval>('month');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const status = subscription?.status ?? 'none';
  const banner = subscriptionBanner(status);
  const currentTier = tierFromPlanKey(subscription?.planKey ?? null);
  const features = Object.entries(subscription?.features ?? {})
    .filter(([, value]) => value === true)
    .map(([key]) => key.replace(/_/g, ' '));

  const currentPriceLabel =
    typeof subscription?.planPriceCents === 'number' && subscription?.planCurrency
      ? formatPlanPrice(
          subscription.planPriceCents,
          subscription.planCurrency,
          (subscription.planInterval as BillingInterval | null) ?? 'month',
        )
      : null;

  async function choosePlan(tier: 'starter' | 'practice' | 'chambers'): Promise<void> {
    setError(null);
    setNotice(null);
    const key = planKeyFor(tier, interval);
    const plan = plans.find((row) => row.key === key);
    if (!plan) {
      setError('This plan is not available yet. Please try again in a moment.');
      return;
    }
    try {
      const result = await checkout.mutateAsync({
        planId: plan.id,
        interval,
        currency: plan.currency,
        idempotencyKey: crypto.randomUUID(),
      });
      if (result.url) {
        window.location.assign(result.url);
      } else {
        setNotice('Checkout session created, but no redirect URL was returned.');
      }
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  return (
    <Card>
      <SectionHeader
        eyebrow="Subscription"
        title={subscription?.planName ? `${subscription.planName} plan` : 'No plan attached'}
        description={banner.message}
        actions={
          <Badge
            tone={
              status === 'active'
                ? 'success'
                : status === 'suspended' || status === 'cancelled' || status === 'expired'
                  ? 'danger'
                  : 'warning'
            }
          >
            {status.replace(/_/g, ' ')}
          </Badge>
        }
      />
      <div className="grid gap-5 p-5 lg:grid-cols-3">
        <div className="space-y-2 text-xs">
          <Row label="Your role" value={roleLabel} />
          <Row label="Plan" value={subscription?.planName ?? '—'} />
          <Row label="Price" value={currentPriceLabel ?? '—'} />
          <Row
            label="Current period"
            value={
              subscription?.period.start && subscription.period.end
                ? `${formatDate(subscription.period.start)} – ${formatDate(subscription.period.end)}`
                : '—'
            }
          />
          <Row label="Trial ends" value={formatDate(subscription?.trialEndsAt)} />
          <Row label="Grace ends" value={formatDate(subscription?.graceEndsAt)} />
          <Row
            label="Seats"
            value={
              subscription?.limits.seats === null || subscription?.limits.seats === undefined
                ? 'Unlimited'
                : String(subscription.limits.seats)
            }
          />
        </div>
        <div className="space-y-3">
          <UsageMeter
            label="Members"
            used={subscription?.usage.members ?? 0}
            limit={subscription?.limits.seats ?? null}
            format={(value) => String(value)}
          />
          <UsageMeter
            label="Document storage"
            used={subscription?.usage.storageBytes ?? 0}
            limit={subscription?.limits.storageBytes ?? null}
            format={humanFileSize}
          />
          <UsageMeter
            label="Active matters"
            used={subscription?.usage.matters ?? 0}
            limit={subscription?.limits.matters ?? null}
            format={(value) => String(value)}
          />
          <p className="text-[10px] text-ink-500">
            Usage is calculated server-side by firm_subscription_summary().
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-[0.16em] text-ink-500">Included features</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {features.length === 0 ? (
              <Badge tone="danger">No paid features</Badge>
            ) : (
              features.map((feature) => (
                <Badge key={feature} tone="brass">
                  {feature}
                </Badge>
              ))
            )}
          </div>
          <p className="mt-3 text-[10px] leading-relaxed text-ink-500">
            Billing changes are handled by the server-side checkout flow and Stripe webhooks. This
            screen never writes subscription status directly.
          </p>
        </div>
      </div>

      <div className="border-t border-white/5 px-5 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.16em] text-ink-500">Plans & pricing</p>
            <p className="mt-1 text-xs text-ink-400">
              Flat per-firm pricing in KES. Switch billing interval to compare.
            </p>
          </div>
          <div className="inline-flex items-center rounded-lg border border-white/10 bg-ink-900/60 p-1 text-[11px]">
            <button
              type="button"
              onClick={() => setInterval('month')}
              className={`rounded-md px-3 py-1.5 transition ${interval === 'month' ? 'bg-brass-400/20 text-brass-200' : 'text-ink-400 hover:text-ink-200'}`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setInterval('year')}
              className={`rounded-md px-3 py-1.5 transition ${interval === 'year' ? 'bg-brass-400/20 text-brass-200' : 'text-ink-400 hover:text-ink-200'}`}
            >
              Yearly <span className="ml-1 text-[10px] text-sage-300">({YEARLY_SAVINGS_LABEL})</span>
            </button>
          </div>
        </div>

        {(error || checkout.error) && (
          <div className="mt-3">
            <ErrorNotice message={error ?? messageForError(checkout.error)} />
          </div>
        )}
        {notice && <p className="mt-3 text-[11px] text-sage-300">{notice}</p>}

        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {PLAN_TIERS.map((tier) => {
            const isCurrent = currentTier === tier.tier;
            const monthly = tier.monthlyPriceCents;
            const yearly = tier.yearlyPriceCents;
            const priceCents = interval === 'year' ? yearly : monthly;
            const priceLabel =
              tier.tier === 'trial'
                ? 'KES 0'
                : priceCents !== null
                  ? formatMoney(priceCents, tier.currency)
                  : '—';
            const cadence =
              tier.tier === 'trial' ? '14-day trial' : interval === 'year' ? '/ year' : '/ month';
            const savings =
              tier.tier !== 'trial' && monthly !== null && yearly !== null
                ? monthly * 12 - yearly
                : 0;
            const canChoose = canManageBilling && tier.tier !== 'trial';

            return (
              <div
                key={tier.tier}
                className={`relative rounded-xl border p-4 ${
                  tier.featured
                    ? 'border-brass-400/40 bg-brass-400/[0.05]'
                    : 'border-white/10 bg-ink-950/40'
                }`}
              >
                {tier.featured && (
                  <span className="absolute -top-2 right-3 rounded-full border border-brass-400/40 bg-ink-950 px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] text-brass-200">
                    Most popular
                  </span>
                )}
                <p className="text-sm font-medium text-ink-100">{tier.label}</p>
                <p className="mt-1 text-[11px] text-ink-500">{tier.description}</p>
                <div className="mt-3">
                  <span className="text-xl font-semibold text-ink-50">{priceLabel}</span>
                  <span className="ml-1 text-[11px] text-ink-500">{cadence}</span>
                </div>
                {interval === 'year' && savings > 0 && (
                  <p className="mt-1 text-[10px] text-sage-300">
                    Saves {formatMoney(savings, tier.currency)} ({YEARLY_SAVINGS_LABEL})
                  </p>
                )}
                <ul className="mt-3 space-y-1.5 text-[11px] text-ink-300">
                  {tier.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-sage-400/80" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4">
                  {tier.tier === 'trial' ? (
                    <p className="text-[10px] text-ink-500">Applied automatically on firm creation.</p>
                  ) : isCurrent ? (
                    <Button variant="secondary" disabled className="w-full">
                      Current plan
                    </Button>
                  ) : (
                    <Button
                      className="w-full"
                      variant={tier.featured ? 'primary' : 'secondary'}
                      disabled={!canChoose || checkout.isPending || plansQuery.isPending}
                      onClick={() => {
                        if (tier.tier !== 'trial') void choosePlan(tier.tier);
                      }}
                      title={!canManageBilling ? 'Only firm owners/admins with billing.manage can change plans.' : undefined}
                    >
                      {checkout.isPending ? 'Redirecting…' : `Choose ${tier.name}`}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {!canManageBilling && (
          <p className="mt-3 text-[10px] text-ink-500">
            You can view plans, but only a firm member with billing.manage can start checkout.
          </p>
        )}
      </div>
    </Card>
  );
}

function AuditLogCard({
  members,
}: {
  members: ReturnType<typeof useWorkspace>['members'];
}) {
  const auditQuery = useAuditLogs(25);
  const logs = auditQuery.data ?? [];
  const memberById = useMemo(
    () => new Map(members.map((member) => [member.user_id, member])),
    [members],
  );

  return (
    <Card>
      <SectionHeader
        eyebrow="Security & compliance"
        title="Audit log"
        description="Append-only record of firm activity enforced by Postgres RLS (requires audit.read)."
        actions={<Badge tone="neutral">{logs.length}</Badge>}
      />
      {auditQuery.isPending ? (
        <LoadingBlock label="Loading audit log…" />
      ) : auditQuery.error ? (
        <div className="p-5">
          <ErrorNotice
            message={messageForError(auditQuery.error)}
            onRetry={() => void auditQuery.refetch()}
          />
        </div>
      ) : logs.length === 0 ? (
        <p className="px-5 py-6 text-xs text-ink-500">No audit entries recorded yet.</p>
      ) : (
        <ul className="divide-y divide-white/5">
          {logs.map((entry) => {
            const actor = entry.actor_id ? memberById.get(entry.actor_id) : null;
            return (
              <li key={entry.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs text-ink-200">{entry.action}</p>
                  <p className="truncate text-[10px] text-ink-500">
                    {actor?.profiles?.full_name ?? (entry.actor_id ? 'Member' : 'System')} ·{' '}
                    {entry.entity_type}
                  </p>
                </div>
                <span className="shrink-0 text-[10px] text-ink-500">
                  {formatDateTime(entry.created_at)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-white/5 pb-1.5">
      <span className="text-ink-500">{label}</span>
      <span className="text-right text-ink-200">{value}</span>
    </div>
  );
}
