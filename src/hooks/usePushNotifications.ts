"use client";

import { useEffect, useState, useCallback } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

type NotificationPermission = "default" | "granted" | "denied";

type UsePushNotificationsReturn = {
  isSupported: boolean;
  permission: NotificationPermission;
  isSubscribed: boolean;
  isLoading: boolean;
  /** Why the last try to turn alerts on failed, in plain words. */
  error: string | null;
  subscribe: () => Promise<void>;
  unsubscribe: () => Promise<void>;
};

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array) {
  if (!a) return true;
  const view = new Uint8Array(a);
  if (view.length !== b.length) return false;
  return view.every((byte, index) => byte === b[index]);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Timed out")), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (reason) => {
        window.clearTimeout(timer);
        reject(reason);
      },
    );
  });
}

export function usePushNotifications(): UsePushNotificationsReturn {
  const [isSupported, setIsSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // undefined while loading, null when the server has no keys set.
  const serverVapidKey = useQuery(api.pushSubscriptions.getVapidPublicKey);

  const saveSub = useMutation(api.pushSubscriptions.savePushSubscription);
  const deleteSub = useMutation(api.pushSubscriptions.deletePushSubscription);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    const handleMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === "PLAY_NOTIFICATION_SOUND") {
        const audio = new Audio("/notification2.mp3");
        audio.play().catch(() => {});
      }
    };

    navigator.serviceWorker.addEventListener("message", handleMessage);
    return () => navigator.serviceWorker.removeEventListener("message", handleMessage);
  }, []);

  useEffect(() => {
    const supported =
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;

    setIsSupported(supported);

    if (!supported) return;

    setPermission(Notification.permission);

    void navigator.serviceWorker
      .register("/sw.js")
      .then(async (registration) => {
        const existing = await registration.pushManager.getSubscription();
        setSubscription(existing);
        // Re-sync to Convex in case the DB record was lost (e.g., stale removal)
        if (existing) {
          const json = existing.toJSON();
          await saveSub({
            endpoint: existing.endpoint,
            p256dh: json.keys?.p256dh ?? "",
            auth: json.keys?.auth ?? "",
          }).catch(() => {
            // Silently fail — user may not be authenticated yet
          });
        }
      })
      .catch(() => {
        // SW registration failed silently
      });
  }, [saveSub]);

  const subscribe = useCallback(async () => {
    if (!isSupported) return;

    setIsLoading(true);
    setError(null);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);

      if (result !== "granted") {
        if (result === "default") setError("The browser didn't turn alerts on. Try again and choose Allow.");
        return;
      }

      // The server's key first, so the browser and the server always use the same pair.
      const vapidPublicKey = serverVapidKey || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!vapidPublicKey) {
        setError(
          serverVapidKey === undefined
            ? "Still connecting. Try again in a moment."
            : "Turn alerts aren't set up on this site yet.",
        );
        return;
      }

      const registration = await withTimeout(
        navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready),
        10_000,
      );
      const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);

      let pushSub = await registration.pushManager.getSubscription();
      if (pushSub && !sameKey(pushSub.options.applicationServerKey, applicationServerKey)) {
        // Made with an older key: the server can't reach it, so start over.
        await pushSub.unsubscribe();
        pushSub = null;
      }
      if (!pushSub) {
        pushSub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        });
      }

      const json = pushSub.toJSON();
      await saveSub({
        endpoint: pushSub.endpoint,
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
      });
      setSubscription(pushSub);
    } catch (cause) {
      console.error("[push] Turning alerts on failed", cause);
      setError("Turn alerts couldn't be switched on in this browser. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [isSupported, saveSub, serverVapidKey]);

  const unsubscribe = useCallback(async () => {
    if (!subscription) return;

    setIsLoading(true);
    try {
      const endpoint = subscription.endpoint;
      await subscription.unsubscribe();
      setSubscription(null);
      await deleteSub({ endpoint });
    } finally {
      setIsLoading(false);
    }
  }, [subscription, deleteSub]);

  return {
    isSupported,
    permission,
    isSubscribed: subscription !== null,
    isLoading,
    error,
    subscribe,
    unsubscribe,
  };
}
