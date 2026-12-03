'use client';

import { useCallback, useEffect, useState } from 'react';
import { accountRequest } from './account-api';
import { useCustomerSession } from './customer-session';
import type { OrderPlan, PlanEstimate, PlanItem } from './plans-model';

export type PlanDraft = {
  name: string;
  cadence: OrderPlan['cadence'];
  next_run_on: string;
  delivery_window: string;
  mode: 'retail' | 'wholesale';
  budget: number | null;
  source_list_id: string | null;
  items: PlanItem[];
};

/** Planned orders for the signed-in customer (empty for guests). */
export function usePlans() {
  const { status, getIdToken } = useCustomerSession();
  const signedIn = status === 'signed_in' || status === 'needs_registration';
  const [plans, setPlans] = useState<OrderPlan[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const call = useCallback(async <T,>(path: string, init?: { method?: string; body?: unknown }) => {
    const token = await getIdToken();
    if (!token) throw new Error('Log in to plan orders.');
    return accountRequest<T>(token, path, init);
  }, [getIdToken]);

  const reload = useCallback(async () => {
    if (!signedIn) {
      setPlans([]);
      return;
    }
    setLoading(true);
    try {
      const result = await call<{ plans: OrderPlan[] }>('/me/plans');
      setPlans(result.plans);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your planned orders.');
    } finally {
      setLoading(false);
    }
  }, [call, signedIn]);

  useEffect(() => { void reload(); }, [reload]);

  const create = useCallback(async (draft: PlanDraft) => {
    await call('/me/plans', { body: draft });
    await reload();
  }, [call, reload]);

  const update = useCallback(async (id: string, patch: Partial<PlanDraft> & { status?: 'active' | 'paused' | 'cancelled'; skip?: true; confirm?: true }) => {
    await call(`/me/plans/${id}`, { method: 'PATCH', body: patch });
    await reload();
  }, [call, reload]);

  const cancel = useCallback(async (id: string) => {
    await call(`/me/plans/${id}`, { method: 'DELETE' });
    await reload();
  }, [call, reload]);

  const estimate = useCallback((mode: 'retail' | 'wholesale', items: PlanItem[]) => call<PlanEstimate>('/me/plans/estimate', { body: { mode, items } }), [call]);

  return { plans, loading, error, signedIn, reload, create, update, cancel, estimate };
}
