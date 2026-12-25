import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

import { Pencil } from "lucide-react";

import { AppHeader } from "@/components/ui/app-header";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsCut } from "@/components/ui/use-is-cut";

import { useDesign } from "./design-provider";
import { findShownFocus } from "./find-shown-focus";
import { LegendPopover } from "./legend-popover";
import { TitleAndLocationDialog, useOpenOnFirstLoad } from "./title-and-location-dialog";

import type { ReactNode } from "react";

interface CanvasHeaderProps {
  /** `AccountPanel`, server-rendered and handed through — see `Canvas`. */
  account: ReactNode;
  /** Controls beside the legend, from the page — see `Canvas`. */
  actions?: ReactNode;
}

/**
 * The page header: where you are, who you are, and who else can see this.
 *
 * There is no `"use client"`: it renders `account` and `history`, both already server-rendered nodes.
 *
 * **`history` is wrapped in a fragment, and that is not decoration.** It is a client component handed
 * down as a prop from a server component, so it crosses the RSC boundary as a client reference and is
 * re-created on the client, arriving without the internal "already checked for a key" mark that `jsx`
 * puts on children written inline here. Dropped straight into this row it is an unkeyed element in a
 * children array, and the reconciler says so. The fragment is what the array holds instead, and it IS
 * written here, so it carries the mark. `account` needs no wrapper: it is a server component, so what
 * crosses is its rendered output.
 */
/**
 * The document's own name, live.
 *
 * Read from the store rather than threaded from the scene, because the title is
 * about to become editable: a value copied in when the canvas mounted would
 * keep showing the old name until a reload.
 */
const useDocumentTitle = (): string => useDesign((state) => state.design.title);

export function CanvasHeader({ account, actions }: CanvasHeaderProps) {
  const title = useDocumentTitle();

  return (
    <AppHeader
      account={account}
      actions={
        <>
          {actions}
          <LegendPopover />
        </>
      }
    >
      {/*
        The document, next to the product. The header named the app and never
        the thing being edited, so the one piece of state a person came here for
        was the one thing the chrome did not say.
      */}
      {title === "" ? (
        <h1 className="sr-only">Untitled design</h1>
      ) : (
        <DocumentTitle title={title} />
      )}
    </AppHeader>
  );
}

/** Never narrower than the wordmark side, and wide enough to clear the controls when they grow. */
const MINIMUM_INSET_PX = 160;
const GAP_PX = 16;
/** Narrower than this, a title shows a few letters and an ellipsis, which names nothing. */
const MINIMUM_TITLE_PX = 96;

interface TitleBand {
  inset: number;
  hasRoom: boolean;
}

/**
 * The inset that keeps a centred title clear of the header's controls on both sides, so a long
 * title ends in an ellipsis rather than running under them, and whether that leaves room for a
 * title at all. It changes when the controls or the window change width, never with the camera.
 */
const useClearOfControls = (band: RefObject<HTMLDivElement | null>): TitleBand => {
  const [titleBand, setTitleBand] = useState<TitleBand>({
    inset: MINIMUM_INSET_PX,
    hasRoom: true,
  });

  useEffect(() => {
    const header = band.current?.closest("header");
    const controls = header?.querySelector("[data-header-controls]");
    if (!header || !controls) return undefined;

    const measure = () => {
      const headerBox = header.getBoundingClientRect();
      const fromRightEdge = headerBox.right - controls.getBoundingClientRect().left;
      const inset = Math.max(MINIMUM_INSET_PX, fromRightEdge + GAP_PX);
      setTitleBand({ inset, hasRoom: headerBox.width - 2 * inset >= MINIMUM_TITLE_PX });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(controls);
    observer.observe(header);
    return () => {
      observer.disconnect();
    };
  }, [band]);

  return titleBand;
};

/**
 * The document's name. A click opens the dialog that changes the name and the location.
 *
 * Absolutely centred on the HEADER rather than laid out between the wordmark
 * and the controls: those two groups have different widths, and one that grows
 * -- the presence roster gains an avatar per person in the room -- would slide
 * the title sideways as people arrive. Centred against the bar itself, it
 * stays put.
 *
 * `pointer-events-none` on the wrapper with `pointer-events-auto` on the
 * control: the band spans the full width to centre in, and without this it
 * would sit over the board and swallow clicks meant for a node.
 */
function DocumentTitle({ title }: { title: string }) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const openDialog = useCallback(() => {
    openerRef.current = findShownFocus();
    setIsDialogOpen(true);
  }, []);
  useOpenOnFirstLoad(openDialog);
  const band = useRef<HTMLDivElement>(null);
  const [titleRef, isTitleCut] = useIsCut<HTMLSpanElement>(title);
  const { inset, hasRoom } = useClearOfControls(band);

  useEffect(() => {
    document.title = `${title} · KZKT`;
  }, [title]);

  const centred =
    "pointer-events-none absolute inset-x-0 flex justify-center [&>*]:pointer-events-auto";
  const insetStyle = { paddingInline: inset };

  if (!hasRoom) {
    return (
      <div ref={band} className="sr-only">
        <h1>{title}</h1>
        <TitleAndLocationDialog
          title={title}
          isOpen={isDialogOpen}
          onOpenChange={setIsDialogOpen}
        />
      </div>
    );
  }

  return (
    <div ref={band} className={centred} style={insetStyle}>
      <h1 className="flex min-w-0">
        <Tooltip disabled={!isTitleCut}>
          <TooltipTrigger
            render={
              <button
                type="button"
                onClick={openDialog}
                className="group/title flex min-w-0 items-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-base font-semibold text-foreground transition-colors hover:bg-accent focus-ring"
              />
            }
          >
            <span ref={titleRef} className="truncate">
              {title}
            </span>
            <Pencil
              aria-hidden
              className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/title:opacity-100 group-focus-visible/title:opacity-100"
            />
          </TooltipTrigger>
          <TooltipContent variant="note" side="bottom" className="wrap-anywhere">
            {title}
          </TooltipContent>
        </Tooltip>
      </h1>
      <TitleAndLocationDialog
        title={title}
        isOpen={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        openerRef={openerRef}
      />
    </div>
  );
}
