import { useLayoutEffect, useRef, type ReactNode } from "react";
import { SectionCard } from "@fungi.computer/caps/blocks/section-card";
import {
  Card,
  CardContent,
  CardHeader,
} from "@fungi.computer/caps/components/card";
import type { AppGillDesktopSize } from "@fungi.computer/gills";

/** Host-owned presentation; content, edit gestures and size selection stay with the caller. */
export function GillFrame({
  title,
  appHeader,
  size,
  editHandle,
  children,
  onContentHeight,
  headerless = false,
}: {
  title: string;
  /**
   * No visible heading: `title` only names the card for assistive technology.
   * The header row is drawn only for `editHandle`, and takes its room from the
   * body so the card keeps its size.
   */
  headerless?: boolean;
  appHeader?: Readonly<{ name: string; icon: ReactNode }> | undefined;
  size: AppGillDesktopSize;
  editHandle?: ReactNode;
  children: ReactNode;
  onContentHeight?: ((height: number) => void) | undefined;
}) {
  const card = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const report = useRef(onContentHeight);
  report.current = onContentHeight;
  const measuring = onContentHeight !== undefined;
  useLayoutEffect(() => {
    if (!measuring) return;
    const root = card.current;
    const body = content.current;
    const section = body?.parentElement?.parentElement;
    if (!root || !body || !section) return;
    const header = headerless
      ? null
      : root.querySelector(":scope > .caps-card-header");
    const measure = () => {
      const rootStyle = getComputedStyle(root);
      const sectionStyle = getComputedStyle(section);
      const height =
        (header?.getBoundingClientRect().height ?? 0) +
        body.getBoundingClientRect().height +
        parseFloat(sectionStyle.paddingTop) +
        parseFloat(sectionStyle.paddingBottom) +
        parseFloat(rootStyle.borderTopWidth) +
        parseFloat(rootStyle.borderBottomWidth);
      if (Number.isFinite(height) && height > 0)
        report.current?.(Math.ceil(height));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    if (header) observer.observe(header);
    measure();
    return () => {
      observer.disconnect();
    };
  }, [measuring, headerless]);
  const fitted = useRef<HTMLDivElement>(null);
  const editing = editHandle !== undefined;
  // A headerless body keeps its layout height under the header row, so the
  // card never grows; what no longer fits is drawn smaller.
  useLayoutEffect(() => {
    const root = card.current;
    const body = content.current;
    const target = fitted.current;
    const section = body?.parentElement?.parentElement;
    const header = root?.querySelector(":scope > .caps-card-header");
    if (!editing || !root || !body || !target || !section || !header) return;
    const scale = () => {
      const style = getComputedStyle(section);
      const room =
        root.clientHeight -
        header.getBoundingClientRect().height -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom);
      const natural = body.getBoundingClientRect().height;
      target.style.scale =
        natural > room && room > 0 ? String(room / natural) : "";
    };
    const observer = new ResizeObserver(scale);
    observer.observe(root);
    observer.observe(header);
    observer.observe(body);
    scale();
    return () => {
      observer.disconnect();
      target.style.scale = "";
    };
  }, [editing]);
  const scroller = useRef<HTMLDivElement>(null);
  // A bounded Gill scrolls its rows. At rest its body ends on a row boundary,
  // so the last visible row is whole and the rest wait below the scroll.
  useLayoutEffect(() => {
    const root = card.current;
    const viewport = scroller.current;
    const body = content.current;
    const section = body?.parentElement?.parentElement;
    if (!root || !viewport || !body || !section) return;
    const header = root.querySelector(":scope > .caps-card-header");
    const fit = () => {
      const sectionStyle = getComputedStyle(section);
      // The room the card leaves for its body, read from the card so a
      // limit set here never feeds back into it.
      const room =
        root.clientHeight -
        (header?.getBoundingClientRect().height ?? 0) -
        parseFloat(sectionStyle.paddingTop) -
        parseFloat(sectionStyle.paddingBottom);
      const top = body.getBoundingClientRect().top;
      // A row is cut when the body ends inside its content; losing only its
      // bottom padding leaves the row whole.
      const cut = [...body.querySelectorAll(".list > li")]
        .map((row) => {
          const box = row.getBoundingClientRect();
          return {
            top: box.top - top,
            content:
              box.bottom -
              top -
              parseFloat(getComputedStyle(row).paddingBottom),
          };
        })
        .find((row) => row.top < room && row.content > room + 0.5);
      viewport.style.maxHeight = cut ? `${String(Math.floor(cut.top))}px` : "";
    };
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    if (header) observer.observe(header);
    observer.observe(body);
    fit();
    return () => {
      observer.disconnect();
    };
  }, []);
  const rows = (
    <div ref={scroller} className="tourtois-gill-body">
      <div ref={content} className="tourtois-gill-content">
        {headerless ? (
          <div ref={fitted} className="tourtois-gill-fit">
            {children}
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
  if (headerless)
    return (
      <Card
        ref={card}
        variant="outline"
        className="tourtois-gill-frame"
        role="region"
        aria-label={title}
        data-headerless=""
        data-gill-size={size}
      >
        {editing ? (
          <CardHeader>
            <div className="caps-section-card-heading-row">{editHandle}</div>
          </CardHeader>
        ) : null}
        <CardContent>{rows}</CardContent>
      </Card>
    );
  return (
    <SectionCard
      ref={card}
      className="tourtois-gill-frame"
      heading={
        appHeader ? (
          <span className="flex min-w-0 items-center gap-sm">
            <span className="tourtois-gill-frame-icon">{appHeader.icon}</span>
            <span className="truncate">
              {appHeader.name === title
                ? title
                : `${appHeader.name} ${title.charAt(0).toLowerCase()}${title.slice(1)}`}
            </span>
          </span>
        ) : (
          title
        )
      }
      data-gill-size={size}
      actions={editHandle}
    >
      {rows}
    </SectionCard>
  );
}
