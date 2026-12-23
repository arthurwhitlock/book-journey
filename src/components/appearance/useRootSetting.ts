"use client";

import { useCallback, useSyncExternalStore } from "react";

import type { RootSetting } from "./rootSetting";

const listeners = new Set<() => void>();

function valueOf<Value extends string>({ values, fallback }: RootSetting<Value>, stored: string | null | undefined) {
  return values.find((value) => value === stored) ?? fallback;
}

function apply(name: string, value: string) {
  document.documentElement.dataset[name] = value;
  listeners.forEach((listener) => listener());
}

/** One of the looks in `RootSetting`, and how to change it. */
export function useRootSetting<Value extends string>(setting: RootSetting<Value>) {
  const subscribe = useCallback(
    (listener: () => void) => {
      // Another tab changed it: follow along.
      const onStorage = (event: StorageEvent) => {
        if (event.key === setting.storageKey) apply(setting.name, valueOf(setting, event.newValue));
      };
      listeners.add(listener);
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
    [setting],
  );
  const value = useSyncExternalStore(
    subscribe,
    () => valueOf(setting, document.documentElement.dataset[setting.name]),
    () => setting.fallback,
  );
  const change = (next: Value) => {
    try {
      localStorage.setItem(setting.storageKey, next);
    } catch {
      // Storage can be blocked; the choice lasts for this visit.
    }
    apply(setting.name, next);
  };
  return [value, change] as const;
}
