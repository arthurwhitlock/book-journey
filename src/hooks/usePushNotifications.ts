"use client";

import { useEffect, useState, useCallback } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

/** Two soft wooden notes, in the same family as the shelf and page sounds. */
const NOTIFICATION_SOUND = "/sounds/notification.mp3";
/** Clearly above the page turn, so it carries from another tab without being loud. */
const NOTIFICATION_VOLUME = 0.35;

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

type PushStep = "permission" | "worker" | "key" | "subscribe" | "save";

/** A plain reason for the reader, with the browser's own words after it so it can be reported. */
function explainPushError(step: PushStep, cause: unknown): string {
  const name = cause instanceof Error || cause instanceof DOMException ? cause.name : "Error";
  const message = cause instanceof Error || cause instanceof DOMException ? cause.message : String(cause);
  const detail = ` (${step}: ${name}${message ? `, ${message}` : ""})`.slice(0, 200);

  let reason: string;
  if (step === "worker") {
    reason = "The site's background helper didn't start. Reload the page and try again.";
  } else if (step === "key" || name === "InvalidAccessError" || name === "InvalidCharacterError") {
    reason = "The site's alert key isn't valid, so the browser refused it.";
  } else if (step === "subscribe" && name === "NotAllowedError") {
    reason = "The browser blocked alerts for this site. Allow notifications in the site settings.";
  } else if (step === "subscribe") {
    // Chromium builds without Google services (Helium, ungoogled-chromium) have no push
    // service at all, and Brave has it off by default.
    reason =
      "This browser doesn't support web push, so turn alerts can't reach it. Use Chrome, Edge or Firefox for alerts. In Brave, turn on \"Use Google services for push messaging\" in Privacy settings.";
  } else if (step === "save") {
    reason = "Alerts were set up in the browser but couldn't be saved. Make sure you're signed in and try again.";
  } else {
    reason = "Turn alerts couldn't be switched on in this browser.";
  }
  return reason + detail;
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
        const audio = new Audio(NOTIFICATION_SOUND);
        audio.volume = NOTIFICATION_VOLUME;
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
    let step: PushStep = "permission";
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

      step = "worker";
      const registration = await withTimeout(
        navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready),
        10_000,
      );
      step = "key";
      const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
      if (applicationServerKey.length !== 65 || applicationServerKey[0] !== 4) {
        throw new DOMException(`Key is ${applicationServerKey.length} bytes`, "InvalidAccessError");
      }

      let pushSub = await registration.pushManager.getSubscription();
      if (pushSub && !sameKey(pushSub.options.applicationServerKey, applicationServerKey)) {
        // Made with an older key: the server can't reach it, so start over.
        await pushSub.unsubscribe();
        pushSub = null;
      }
      if (!pushSub) {
        step = "subscribe";
        pushSub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        });
      }

      step = "save";
      const json = pushSub.toJSON();
      await saveSub({
        endpoint: pushSub.endpoint,
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
      });
      setSubscription(pushSub);
    } catch (cause) {
      console.error(`[push] Turning alerts on failed at step "${step}"`, cause);
      setError(explainPushError(step, cause));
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
