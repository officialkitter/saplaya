'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { accountRequest } from './account-api';
import { useCustomerSession } from './customer-session';
import { addProductToList, isUuid, listPayload, mergeLocalIntoAccount, newId, normalizeLists, type ListItem, type ShoppingList } from './lists-model';

const STORAGE_KEY = 'saplaya.lists.v1';
const SYNC_DELAY_MS = 800;

type ListsValue = {
  lists: ShoppingList[];
  ready: boolean;
  syncing: boolean;
  syncError: string;
  createList: (name: string) => ShoppingList;
  renameList: (listId: string, name: string) => void;
  deleteList: (listId: string) => void;
  addProduct: (listId: string, product: { id: string; name: string; unit: string }, qty?: number) => void;
  addFreeText: (listId: string, name: string, qty: number, unit: string) => void;
  updateItem: (listId: string, itemId: string, patch: Partial<Omit<ListItem, 'id'>>) => void;
  removeItem: (listId: string, itemId: string) => void;
  reorderItems: (listId: string, items: ListItem[]) => void;
  refresh: () => Promise<void>;
};

const ListsContext = createContext<ListsValue | null>(null);

function isList(value: unknown): value is ShoppingList {
  if (typeof value !== 'object' || value === null) return false;
  const list = value as Record<string, unknown>;
  return typeof list.id === 'string' && typeof list.name === 'string' && Array.isArray(list.items);
}

/**
 * Local-first lists. Guests keep them in this browser. Signed-in customers' lists live on their
 * account: local lists are uploaded at sign-in and every edit is saved (debounced) to the API.
 */
export function ListsProvider({ children }: { children: ReactNode }) {
  const { status, getIdToken } = useCustomerSession();
  const [lists, setLists] = useState<ShoppingList[]>(() => normalizeLists([]));
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState('');
  const listsRef = useRef(lists);
  const dirty = useRef(new Set<string>());
  const timer = useRef<number | null>(null);
  const signedIn = status === 'signed_in' || status === 'needs_registration';
  const signedInRef = useRef(signedIn);
  listsRef.current = lists;
  signedInRef.current = signedIn;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) setLists(normalizeLists(parsed.filter(isList)));
      }
    } catch (error) {
      console.error('Could not restore your lists:', error);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lists));
    } catch (error) {
      console.error('Could not save your lists:', error);
    }
  }, [lists, ready]);

  const fetchAccountLists = useCallback(async (token: string) => {
    const { lists: remote } = await accountRequest<{ lists: ShoppingList[] }>(token, '/me/lists');
    return remote.map((list) => ({ ...list, synced: true }));
  }, []);

  const saveList = useCallback(async (token: string, list: ShoppingList) => {
    const id = isUuid(list.id) ? list.id : newId();
    const { id: savedId } = await accountRequest<{ id: string }>(token, `/me/lists/${id}`, { method: 'PUT', body: listPayload(list) });
    return savedId;
  }, []);

  const refresh = useCallback(async () => {
    const token = await getIdToken();
    if (!token) return;
    setLists(normalizeLists(await fetchAccountLists(token)));
  }, [fetchAccountLists, getIdToken]);

  // Sign-in: upload browser lists, then adopt the account's lists. Sign-out: keep only browser-only lists.
  useEffect(() => {
    if (!ready || status === 'loading') return;
    if (!signedIn) {
      setLists((current) => normalizeLists(current.filter((list) => !list.synced).map((list) => (list.kind === 'wishlist' && list.synced ? { ...list, items: [] } : list))));
      return;
    }
    let active = true;
    void (async () => {
      setSyncing(true);
      try {
        const token = await getIdToken();
        if (!token) return;
        const remote = await fetchAccountLists(token);
        for (const upload of mergeLocalIntoAccount(listsRef.current, remote)) await saveList(token, upload);
        const fresh = await fetchAccountLists(token);
        if (active) {
          setLists(normalizeLists(fresh));
          setSyncError('');
        }
      } catch (error) {
        console.error('Could not sync your lists:', error instanceof Error ? error.message : error);
        if (active) setSyncError('Your lists are saved on this device and will sync when the connection is back.');
      } finally {
        if (active) setSyncing(false);
      }
    })();
    return () => { active = false; };
  }, [ready, status, signedIn, getIdToken, fetchAccountLists, saveList]);

  const flush = useCallback(async () => {
    timer.current = null;
    if (!signedInRef.current || !dirty.current.size) return;
    const token = await getIdToken();
    if (!token) return;
    const ids = [...dirty.current];
    dirty.current.clear();
    for (const id of ids) {
      const list = listsRef.current.find((item) => item.id === id);
      if (!list || list.role === 'viewer') continue;
      try {
        const savedId = await saveList(token, list);
        setLists((current) => current.map((item) => (item.id === id ? { ...item, id: savedId, synced: true } : item)));
        setSyncError('');
      } catch (error) {
        dirty.current.add(id);
        setSyncError(error instanceof Error ? error.message : 'Could not save your list.');
      }
    }
  }, [getIdToken, saveList]);

  const markDirty = useCallback((listId: string) => {
    if (!signedInRef.current) return;
    dirty.current.add(listId);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), SYNC_DELAY_MS);
  }, [flush]);

  const touch = useCallback((listId: string, change: (list: ShoppingList) => ShoppingList) => {
    setLists((current) => current.map((list) => (list.id === listId && list.role !== 'viewer' ? { ...change(list), updated_at: new Date().toISOString() } : list)));
    markDirty(listId);
  }, [markDirty]);

  const createList = useCallback((name: string) => {
    const list: ShoppingList = { id: newId(), name: name.trim().slice(0, 60) || 'My list', kind: 'list', items: [], role: 'owner', updated_at: new Date().toISOString() };
    setLists((current) => [...current, list]);
    markDirty(list.id);
    return list;
  }, [markDirty]);

  const deleteList = useCallback((listId: string) => {
    const list = listsRef.current.find((item) => item.id === listId);
    if (!list || list.kind === 'wishlist') return;
    setLists((current) => current.filter((item) => item.id !== listId));
    dirty.current.delete(listId);
    if (list.synced) {
      void getIdToken().then((token) => token && accountRequest(token, `/me/lists/${listId}`, { method: 'DELETE' }))
        .catch((error: unknown) => setSyncError(error instanceof Error ? error.message : 'Could not delete the list.'));
    }
  }, [getIdToken]);

  const value = useMemo<ListsValue>(() => ({
    lists,
    ready,
    syncing,
    syncError,
    createList,
    renameList: (listId, name) => touch(listId, (list) => ({ ...list, name: name.trim().slice(0, 60) || list.name })),
    deleteList,
    addProduct: (listId, product, qty = 1) => touch(listId, (list) => addProductToList(list, product, qty)),
    addFreeText: (listId, name, qty, unit) => touch(listId, (list) => ({
      ...list,
      items: [...list.items, { id: newId(), product_id: null, name: name.trim().slice(0, 120), qty, unit: unit.trim().slice(0, 20), note: '', checked: false }],
    })),
    updateItem: (listId, itemId, patch) => touch(listId, (list) => ({ ...list, items: list.items.map((item) => (item.id === itemId ? { ...item, ...patch } : item)) })),
    removeItem: (listId, itemId) => touch(listId, (list) => ({ ...list, items: list.items.filter((item) => item.id !== itemId) })),
    reorderItems: (listId, items) => touch(listId, (list) => ({ ...list, items })),
    refresh,
  }), [lists, ready, syncing, syncError, createList, touch, deleteList, refresh]);

  return <ListsContext.Provider value={value}>{children}</ListsContext.Provider>;
}

export function useLists() {
  const context = useContext(ListsContext);
  if (!context) throw new Error('useLists must be used within ListsProvider.');
  return context;
}
