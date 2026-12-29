"use client";
import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cx } from "@/components/ui/kit";
import "./full-page-loader.css";

const noop = () => () => {};
/** False on the server and while hydrating, true once the client has taken over. */
const useIsClient = () => useSyncExternalStore(noop, () => true, () => false);

/**
 * While mounted: lock page scrolling (keeping the scrollbar's width so nothing shifts), make everything else on
 * the page inert so it cannot be clicked or tabbed to, and move focus onto the loader. Everything is undone on
 * unmount, so the page comes back the same whether the request succeeded, failed or was abandoned.
 */
function useTakeOverPage(ref: RefObject<HTMLDivElement | null>, active: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const { documentElement: html, body } = document;
    const before = { html: html.style.overflow, body: body.style.overflow, pad: body.style.paddingRight };
    const gutter = window.innerWidth - html.clientWidth;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    if (gutter > 0) body.style.paddingRight = `${gutter}px`;

    const inerted: Element[] = [];
    for (let node: Element = el; node.parentElement && node !== body; node = node.parentElement)
      for (const sibling of node.parentElement.children)
        if (sibling !== node && !sibling.hasAttribute("inert")) {
          sibling.setAttribute("inert", "");
          inerted.push(sibling);
        }
    el.focus({ preventScroll: true });

    return () => {
      html.style.overflow = before.html;
      body.style.overflow = before.body;
      body.style.paddingRight = before.pad;
      inerted.forEach((n) => n.removeAttribute("inert"));
    };
  }, [ref, active]);
}

/**
 * Covers the whole viewport (header, footer and cookie banner included) with a white screen holding `children`,
 * for as long as it is mounted. The server and the hydration render place it inline, so a streamed page is covered
 * before any JavaScript runs; on the client it moves into <body> so no ancestor's stacking context can sit above it.
 * If a modal dialog is open it goes inside that instead, because the browser always draws an open modal dialog above
 * everything else on the page.
 * `className` lets the loader style the overlay from its own stylesheet (the brand loader fades it out with one).
 */
export function FullPageLoader({ children, className }: { children: ReactNode; className?: string }) {
  const isClient = useIsClient();
  const ref = useRef<HTMLDivElement>(null);
  useTakeOverPage(ref, isClient);
  const screen = (
    <div ref={ref} tabIndex={-1} className={cx("page-takeover", className)}>
      {children}
    </div>
  );
  // The loader itself is fixed, so it takes no room: this keeps a screenful of height where the page will land, so the
  // footer stays below the fold until the real content arrives instead of jumping down with it. The stylesheet gives
  // it height only for a route's loading screen (a direct child of <main>), never for a loader inside a page.
  const space = <div aria-hidden className="page-takeover-space" />;
  if (!isClient) return <>{space}{screen}</>;
  return <>{space}{createPortal(screen, document.querySelector<HTMLDialogElement>("dialog[open]") ?? document.body)}</>;
}
