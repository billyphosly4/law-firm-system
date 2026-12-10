/**
 * Active workspace: the signed-in member, the firm they are working in, their
 * role-derived permissions and the server-provided subscription snapshot.
 *
 * This provider only runs for an authenticated session. It reads rows the
 * database already filtered, derives a permission set from `role_permissions`,
 * and exposes `can()` for *presentation only*. Every mutation is still
 * re-checked by RLS or an Edge Function.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import type { FirmPermission, MemberRole, SubscriptionSummary } from '@lexflow/shared';
import {
  fetchFirmMembers,
  fetchMemberships,
  fetchRolePermissions,
  fetchSubscriptionSummary,
} from './api';
import type { FirmMemberWithProfile, FirmRow, MembershipRow, RoleRow } from './database';

export interface WorkspaceContextValue {
  userId: string;
  email: string;
  memberships: MembershipRow[];
  firm: FirmRow | null;
  firmId: string | null;
  role: Pick<RoleRow, 'id' | 'key' | 'name' | 'level'> | null;
  roleKey: MemberRole | null;
  permissions: ReadonlySet<FirmPermission>;
  subscription: SubscriptionSummary | null;
  members: FirmMemberWithProfile[];
  loading: boolean;
  error: string | null;
  setActiveFirm: (firmId: string) => void;
  refresh: () => void;
  can: (permission: FirmPermission) => boolean;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({
  session,
  children,
}: {
  session: Session;
  children: ReactNode;
}) {
  const userId = session.user.id;
  const email = session.user.email ?? '';

  const membershipsQuery = useQuery({
    queryKey: ['memberships', userId],
    queryFn: () => fetchMemberships(userId),
    staleTime: 60_000,
  });

  const memberships = membershipsQuery.data ?? [];

  const storageKey = `lexflow.activeFirm.${userId}`;
  const [activeFirmId, setActiveFirmId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(storageKey);
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setActiveFirmId(window.localStorage.getItem(storageKey));
  }, [storageKey]);

  // Keep the selection valid as memberships load or change.
  useEffect(() => {
    if (memberships.length === 0) {
      setActiveFirmId(null);
      return;
    }
    const stillValid = activeFirmId
      ? memberships.some((membership) => membership.firm_id === activeFirmId)
      : false;
    if (!stillValid) {
      setActiveFirmId(memberships[0].firm_id);
    }
  }, [memberships, activeFirmId]);

  const setActiveFirm = useCallback(
    (firmId: string) => {
      setActiveFirmId(firmId);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(storageKey, firmId);
      }
    },
    [storageKey],
  );

  const membership =
    memberships.find((item) => item.firm_id === activeFirmId) ?? memberships[0] ?? null;
  const firm = membership?.firms ?? null;
  const role = membership?.roles ?? null;
  const firmId = membership?.firm_id ?? null;

  const permissionsQuery = useQuery({
    queryKey: ['permissions', role?.id],
    queryFn: () => fetchRolePermissions(role!.id),
    enabled: Boolean(role?.id),
    staleTime: 5 * 60_000,
  });

  const subscriptionQuery = useQuery({
    queryKey: ['subscription', firmId],
    queryFn: () => fetchSubscriptionSummary(firmId!),
    enabled: Boolean(firmId),
    staleTime: 60_000,
  });

  const membersQuery = useQuery({
    queryKey: ['firm-members', firmId],
    queryFn: () => fetchFirmMembers(firmId!),
    enabled: Boolean(firmId),
    staleTime: 60_000,
  });

  const permissions = useMemo<ReadonlySet<FirmPermission>>(
    () => new Set(permissionsQuery.data ?? []),
    [permissionsQuery.data],
  );

  const refresh = useCallback(() => {
    void membershipsQuery.refetch();
    void permissionsQuery.refetch();
    void subscriptionQuery.refetch();
    void membersQuery.refetch();
  }, [membershipsQuery, permissionsQuery, subscriptionQuery, membersQuery]);

  const error =
    membershipsQuery.error ??
    permissionsQuery.error ??
    subscriptionQuery.error ??
    membersQuery.error;

  const can = useCallback(
    (permission: FirmPermission) => permissions.has(permission),
    [permissions],
  );

  const loading =
    membershipsQuery.isPending ||
    (Boolean(role?.id) && permissionsQuery.isPending) ||
    (Boolean(firmId) && subscriptionQuery.isPending);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      userId,
      email,
      memberships,
      firm,
      firmId,
      role,
      roleKey: role?.key ?? null,
      permissions,
      subscription: subscriptionQuery.data ?? null,
      members: membersQuery.data ?? [],
      loading,
      error: error instanceof Error ? error.message : null,
      setActiveFirm,
      refresh,
      can,
    }),
    [
      userId,
      email,
      memberships,
      firm,
      firmId,
      role,
      permissions,
      subscriptionQuery.data,
      membersQuery.data,
      loading,
      error,
      setActiveFirm,
      refresh,
      can,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const value = useContext(WorkspaceContext);
  if (!value) {
    throw new Error('useWorkspace must be used inside <WorkspaceProvider>');
  }
  return value;
}
