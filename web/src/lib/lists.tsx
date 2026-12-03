'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { addProductToList, newId, normalizeLists, type ListItem, type ShoppingList } from './lists-model';

const STORAGE_KEY = 'saplaya.lists.v1';

type ListsValue = {
  lists: ShoppingList[];
  ready: boolean;
  createList: (name: string) => ShoppingList;
  renameList: (listId: string, name: string) => void;
  deleteList: (listId: string) => void;
  addProduct: (listId: string, product: { id: string; name: string; unit: string }, qty?: number) => void;
  addFreeText: (listId: string, name: string, qty: number, unit: string) => void;
  updateItem: (listId: string, itemId: string, patch: Partial<Omit<ListItem, 'id'>>) => void;
  removeItem: (listId: string, itemId: string) => void;
  reorderItems: (listId: string, items: ListItem[]) => void;
  replaceAll: (lists: ShoppingList[]) => void;
};

const ListsContext = createContext<ListsValue | null>(null);

function isList(value: unknown): value is ShoppingList {
  if (typeof value !== 'object' || value === null) return false;
  const list = value as Record<string, unknown>;
  return typeof list.id === 'string' && typeof list.name === 'string' && Array.isArray(list.items);
}

/** Local-first lists: guests keep them in this browser; signed-in customers also sync them (see list sync). */
export function ListsProvider({ children }: { children: ReactNode }) {
  const [lists, setLists] = useState<ShoppingList[]>(() => normalizeLists([]));
  const [ready, setReady] = useState(false);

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

  const touch = useCallback((listId: string, change: (list: ShoppingList) => ShoppingList) => {
    setLists((current) => current.map((list) => (list.id === listId && list.role !== 'viewer' ? { ...change(list), updated_at: new Date().toISOString() } : list)));
  }, []);

  const createList = useCallback((name: string) => {
    const list: ShoppingList = { id: newId(), name: name.trim() || 'My list', kind: 'list', items: [], role: 'owner', updated_at: new Date().toISOString() };
    setLists((current) => [...current, list]);
    return list;
  }, []);

  const value = useMemo<ListsValue>(() => ({
    lists,
    ready,
    createList,
    renameList: (listId, name) => touch(listId, (list) => ({ ...list, name: name.trim() || list.name })),
    deleteList: (listId) => setLists((current) => current.filter((list) => list.id !== listId || list.kind === 'wishlist')),
    addProduct: (listId, product, qty = 1) => touch(listId, (list) => addProductToList(list, product, qty)),
    addFreeText: (listId, name, qty, unit) => touch(listId, (list) => ({
      ...list,
      items: [...list.items, { id: newId(), product_id: null, name: name.trim(), qty, unit: unit.trim(), note: '', checked: false }],
    })),
    updateItem: (listId, itemId, patch) => touch(listId, (list) => ({ ...list, items: list.items.map((item) => (item.id === itemId ? { ...item, ...patch } : item)) })),
    removeItem: (listId, itemId) => touch(listId, (list) => ({ ...list, items: list.items.filter((item) => item.id !== itemId) })),
    reorderItems: (listId, items) => touch(listId, (list) => ({ ...list, items })),
    replaceAll: (next) => setLists(normalizeLists(next)),
  }), [lists, ready, createList, touch]);

  return <ListsContext.Provider value={value}>{children}</ListsContext.Provider>;
}

export function useLists() {
  const context = useContext(ListsContext);
  if (!context) throw new Error('useLists must be used within ListsProvider.');
  return context;
}
