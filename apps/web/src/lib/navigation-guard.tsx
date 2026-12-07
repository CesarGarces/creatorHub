"use client";

import { useMemo, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";

/**
 * In-app navigation guards for programmatic navigation.
 *
 * `<Link>` clicks are intercepted by `useLeaveGuard` (capture listener).
 * Code that navigates with `router.push()` / `router.replace()` (buttons,
 * notifications, redirects in handlers…) goes through the router provided
 * by `GuardedRouterProvider`, which asks the active guards first. A guard
 * that intercepts a destination shows its own confirmation and navigates
 * later with `navigateUnguarded` if the user accepts.
 */

export type NavigationMethod = "push" | "replace";

/** Returns true when it takes over the navigation (e.g. opens a dialog). */
export type NavigationInterceptor = (
  href: string,
  method: NavigationMethod,
) => boolean;

const interceptors = new Set<NavigationInterceptor>();
let bypassDepth = 0;

export function registerNavigationInterceptor(
  interceptor: NavigationInterceptor,
): () => void {
  interceptors.add(interceptor);
  return () => {
    interceptors.delete(interceptor);
  };
}

/** Whether an active guard took over this navigation. */
export function interceptNavigation(
  href: string,
  method: NavigationMethod,
): boolean {
  if (bypassDepth > 0) return false;
  for (const interceptor of interceptors) {
    if (interceptor(href, method)) return true;
  }
  return false;
}

/** Runs a navigation the user already confirmed, skipping the guards. */
export function navigateUnguarded<T>(navigate: () => T): T {
  bypassDepth += 1;
  try {
    return navigate();
  } finally {
    bypassDepth -= 1;
  }
}

/** Test helper: forget every registered interceptor. */
export function __resetNavigationGuardsForTests(): void {
  interceptors.clear();
  bypassDepth = 0;
}

type Href = Parameters<AppRouterInstance["push"]>[0];

/** Wraps a router so push/replace consult the active guards first. */
export function guardRouter(router: AppRouterInstance): AppRouterInstance {
  return {
    ...router,
    push: (href: Href, options?: Parameters<AppRouterInstance["push"]>[1]) => {
      if (interceptNavigation(String(href), "push")) return;
      router.push(href, options);
    },
    replace: (
      href: Href,
      options?: Parameters<AppRouterInstance["replace"]>[1],
    ) => {
      if (interceptNavigation(String(href), "replace")) return;
      router.replace(href, options);
    },
  };
}

/**
 * Provides the guarded router to everything below it (`useRouter()` reads
 * this context). Mounted around the signed-in app.
 */
export function GuardedRouterProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const guarded = useMemo(() => guardRouter(router), [router]);
  return (
    <AppRouterContext.Provider value={guarded}>
      {children}
    </AppRouterContext.Provider>
  );
}
