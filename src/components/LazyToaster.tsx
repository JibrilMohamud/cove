import { lazy, Suspense, useEffect, useState } from "react";
import { onToasterRequest, requestToaster, toasterMounted } from "@/lib/toast";

const Toaster = lazy(() =>
  import("sonner").then(({ Toaster }) => ({
    default: function ReadyToaster(props: Parameters<typeof Toaster>[0]) {
      useEffect(() => toasterMounted(), []);
      return <Toaster {...props} />;
    },
  })),
);

/** Mounts sonner's Toaster when a toast is first shown, or once the page is idle. */
export function LazyToaster(props: {
  theme: "dark";
  position: "bottom-right";
  richColors: boolean;
}) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const stop = onToasterRequest(() => setShow(true));
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(requestToaster, { timeout: 5000 })
      : window.setTimeout(requestToaster, 3000);
    return () => {
      stop();
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, []);
  return show ? (
    <Suspense fallback={null}>
      <Toaster {...props} />
    </Suspense>
  ) : null;
}
