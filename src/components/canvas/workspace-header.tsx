import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";

import { Pencil } from "lucide-react";
import { Eye } from "lucide-react";

import { AppHeader } from "@/components/ui/app-header";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";

import { useDesign } from "./design-provider";
import { LegendPopover } from "./legend-popover";
import { useRenameDesign } from "./rename-design";

import type { ReactNode } from "react";

interface WorkspaceHeaderProps {
  /** `AccountPanel`, server-rendered and handed through — see `Workspace`. */
  account: ReactNode;
  /** Controls beside the legend, from the page — see `Workspace`. */
  actions?: ReactNode;
  /**
   * True when this document cannot be edited from here.
   *
   * **No longer about a role.** It meant "the user is a viewer" until Phase
   * 27 took sharing out; what sets it now is a repository-backed design whose
   * head could not be resolved, so there is nowhere to put a commit.
   * `repositories/design/…/page.tsx`.
   */
  readOnly: boolean;
}

/**
 * The page header: where you are, who you are, and who else can see this.
 *
 * These used to be a strip inside the inspector, which meant collapsing the
 * inspector took the account menu with it. They belong to the page rather than
 * to the panel, so they sit above both it and the board.
 *
 * Opening the inspector is NOT here — that control belongs on the thing it
 * opens, so it can stay in reach at the board's edge once the panel is gone.
 * See `InspectorToggle`. With it went the last hook in this file, which is why
 * there is no `"use client"`: it renders `account` and `history`, both already
 * server-rendered nodes.
 *
 * **`history` is wrapped in a fragment, and that is not decoration.** It is a
 * client component handed down as a prop from a server component, so it crosses
 * the RSC boundary as a client reference and is re-created on the client —
 * arriving without the internal "already checked for a key" mark that `jsx`
 * puts on children written inline here. Dropped straight into this row it is an
 * unkeyed element in a children array, and the reconciler says so: every child
 * in a list should have a unique key. The fragment is what the array holds
 * instead, and it IS written here, so it carries the mark and the node inside it
 * stops being an array element at all. `account` needs no wrapper: it is a
 * server component, so what crosses is its rendered output rather than a
 * reference to be re-created.
 */
/**
 * The document's own name, live.
 *
 * Read from the store rather than threaded from the scene, because the title is
 * about to become editable: a value copied in when the workspace mounted would
 * keep showing the old name until a reload.
 */
const useDocumentTitle = (): string => useDesign((state) => state.design.title);

export function WorkspaceHeader({ account, actions, readOnly }: WorkspaceHeaderProps) {
  const title = useDocumentTitle();

  return (
    <AppHeader
      account={account}
      actions={
        <>
          {/* Why you cannot edit this, stated as a fact about the document
              rather than as a disabled control.

              Filled rather than outlined, because it is not a control: two
              outlined pills in this row read as two things to press, and this
              one does nothing. It used to be the other arm of a conditional
              whose first arm was the Share button — Phase 27 removed that, and
              the badge stands alone. */}
          {readOnly && (
            <Badge variant="secondary" className="h-7 shrink-0 gap-1.5 px-2.5">
              <Eye aria-hidden className="size-3.5 text-muted-foreground" />
              View only
            </Badge>
          )}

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
      {title !== "" && <DocumentTitle title={title} readOnly={readOnly} />}
    </AppHeader>
  );
}

/** Never narrower than the wordmark side, and wide enough to clear the controls when they grow. */
const MINIMUM_INSET_PX = 160;
const GAP_PX = 16;

/**
 * The inset that keeps a centred title clear of the header's controls on both sides, so a long
 * title ends in an ellipsis rather than running under them. It changes when the controls or the
 * window change width, never with the camera.
 */
const useClearOfControls = (band: RefObject<HTMLDivElement | null>): number => {
  const [inset, setInset] = useState(MINIMUM_INSET_PX);

  useEffect(() => {
    const header = band.current?.closest("header");
    const controls = header?.querySelector("[data-header-controls]");
    if (!header || !controls) return undefined;

    const measure = () => {
      const fromRightEdge =
        header.getBoundingClientRect().right - controls.getBoundingClientRect().left;
      setInset(Math.max(MINIMUM_INSET_PX, fromRightEdge + GAP_PX));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(controls);
    observer.observe(header);
    return () => {
      observer.disconnect();
    };
  }, [band]);

  return inset;
};

/**
 * The document's name, and the place it gets changed.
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
 *
 * Committed on Enter or blur rather than on every keystroke, which is where
 * this parts company with the inspector's group rename. That one dispatches as
 * you type under a coalesce key, and it is right to: the label is one field
 * among many and the change is visible in place. A rename here is a discrete
 * act with a confirmation attached, and a toast per keystroke is not a
 * confirmation, it is a stutter.
 *
 * Gated on `readOnly` rather than on ownership. The title lives in the `Design`
 * and travels as a `Command`, so it is the same class of thing as a replica
 * count -- anyone trusted to change what the system IS is trusted to say what
 * it is called.
 */
function DocumentTitle({ title, readOnly }: { title: string; readOnly: boolean }) {
  const renameDesign = useRenameDesign();
  const [draft, setDraft] = useState<string | undefined>();
  const band = useRef<HTMLDivElement>(null);
  const inset = useClearOfControls(band);

  useEffect(() => {
    document.title = `${title} · KZKT`;
  }, [title]);

  const centred =
    "pointer-events-none absolute inset-x-0 flex justify-center [&>*]:pointer-events-auto";
  const insetStyle = { paddingInline: inset };

  if (readOnly) {
    return (
      <div ref={band} className={centred} style={insetStyle}>
        <span title={title} className="truncate text-base font-medium text-foreground">
          {title}
        </span>
      </div>
    );
  }

  /**
   * Escape clears the draft BEFORE the blur it causes, so the blur handler
   * finds nothing to commit rather than committing the edit being abandoned.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
    if (event.key === "Escape") setDraft(undefined);
  };

  const commitDraft = async () => {
    const next = draft?.trim() ?? "";
    setDraft(undefined);
    // Blank and unchanged are both no-ops, and neither deserves a toast: one is
    // a rejection the person can see for themselves, the other is not an event.
    if (next === "" || next === title) return;

    const outcome = await renameDesign(next);
    if (outcome.kind === "refused") {
      toast.add({ title: "Not renamed", description: outcome.reason, type: "error" });
      return;
    }
    const where = outcome.kind === "renamed" ? ", at a new address" : "";
    toast.add({
      title: "Renamed",
      description: `This design is now "${next}"${where}.`,
      type: "success",
    });
  };

  const handleBlur = () => {
    void commitDraft();
  };

  return (
    <div ref={band} className={centred} style={insetStyle}>
      {draft === undefined ? (
        <button
          type="button"
          title={title}
          onClick={() => {
            setDraft(title);
          }}
          className="group/title flex min-w-0 items-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-base font-medium text-foreground transition-colors hover:bg-accent focus-ring"
        >
          <span className="truncate">{title}</span>
          <Pencil
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/title:opacity-100 group-focus-visible/title:opacity-100"
          />
        </button>
      ) : (
        <input
          autoFocus
          aria-label="Design name"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onBlur={handleBlur}
          onKeyDown={onKeyDown}
          className="min-w-0 rounded-md border border-input bg-transparent px-1.5 py-0.5 text-center text-base font-medium text-foreground transition-colors focus-ring"
        />
      )}
    </div>
  );
}
