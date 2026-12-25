/**
 * Toasts without sonner in every page's JavaScript. Calls are queued until
 * the library and its Toaster (mounted by LazyToaster) are ready; the first
 * call, or an idle moment after the page loads, fetches them.
 */
import type { toast as SonnerToast } from "sonner";

type Sonner = typeof SonnerToast;
let library: Promise<Sonner> | null = null;
let markReady: () => void = () => {};
const ready = new Promise<void>((resolve) => (markReady = resolve));
const listeners = new Set<() => void>();
let requested = false;

/** Asks LazyToaster to mount the Toaster (once). */
export function requestToaster() {
  if (requested) return;
  requested = true;
  for (const listener of listeners) listener();
}
export function onToasterRequest(listener: () => void) {
  listeners.add(listener);
  if (requested) listener();
  return () => void listeners.delete(listener);
}
/** Called by the Toaster once it is mounted and listening. */
export function toasterMounted() {
  markReady();
}

function show<K extends "success" | "error" | "message">(kind: K) {
  return (...args: Parameters<Sonner[K]>): void => {
    requestToaster();
    library ??= import("sonner").then(
      (module) => module.toast,
      (error) => {
        library = null; // Try again on the next toast.
        throw error;
      },
    );
    void Promise.all([library, ready])
      .then(([toast]) => (toast[kind] as (...a: Parameters<Sonner[K]>) => unknown)(...args))
      .catch(() => {});
  };
}

export const toast = {
  success: show("success"),
  error: show("error"),
  message: show("message"),
};
