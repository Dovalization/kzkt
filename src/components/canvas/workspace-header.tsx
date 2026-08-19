import { type KeyboardEvent, useState } from "react";
import Link from "next/link";

import { Pencil } from "lucide-react";
import { Eye } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";

import { useDesign, useDesignStore } from "./design-provider";
import { LegendPopover } from "./legend-popover";
import { PresenceRoster } from "./presence-roster";

import type { ReactNode } from "react";

interface WorkspaceHeaderProps {
  /** `AccountPanel`, server-rendered and handed through — see `Workspace`. */
  account: ReactNode;
  /** `SharePanel`, absent for a viewer and for every scene but `"design"`. */
  share?: ReactNode;
  /**
   * `HistoryPanel`. Absent for every scene but `"design"` — a scenario's row is
   * scratch state for an attempt, not a document with a record — and present
   * for a viewer, unlike `share`: reading what happened is not the disclosure
   * this phase gated, authorship is, and that is withheld in the query.
   */
  history?: ReactNode;
  /** True when the viewer's role is `"viewer"` — see `designRoleFor`. */
  readOnly: boolean;
  /**
   * Whose session this is, so `PresenceRoster` can leave them out of the room
   * it shows. Absent for a scene with no room — a scenario joins none.
   */
  selfUserId?: string | undefined;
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
 * there is no `"use client"`: it renders `account` and `share`, both already
 * server-rendered nodes.
 *
 * **`history` and `share` are wrapped in fragments, and that is not
 * decoration.** Both are client components handed down as props from a server
 * component, so they cross the RSC boundary as client references and are
 * re-created on the client — arriving without the internal "already checked for
 * a key" mark that `jsx` puts on children written inline here. Dropped straight
 * into this row they are unkeyed elements in a children array, and the
 * reconciler says so: every child in a list should have a unique key. The
 * fragment is what the array holds instead, and it IS written here, so it
 * carries the mark and the node inside it stops being an array element at all.
 * `account` needs no wrapper: it is a server component, so what crosses is its
 * rendered output rather than a reference to be re-created.
 */
/**
 * The document's own name, live.
 *
 * Read from the store rather than threaded from the scene, because the title is
 * about to become editable: a value copied in when the workspace mounted would
 * keep showing the old name until a reload.
 */
const useDocumentTitle = (): string => useDesign((state) => state.design.title);

export function WorkspaceHeader({
  account,
  share,
  history,
  readOnly,
  selfUserId,
}: WorkspaceHeaderProps) {
  const title = useDocumentTitle();

  return (
    <header className="relative flex h-12 w-full shrink-0 items-center gap-2 border-b border-border bg-card px-4">
      {/*
        Tracked TIGHTER than its natural advance, not wider. Martian Mono sets
        at 0.7em where a typical mono is 0.6, so KZKT is already a wide word --
        letterspacing on top would spread four consonants into four separate
        marks. Pulled in, they read as one.
      */}
      <Link
        href={sceneHref.menu()}
        className="shrink-0 font-mono text-2xl font-bold tracking-[-0.1em] text-foreground"
        aria-label="KZKT home"
      >
        KZKT
      </Link>

      {/*
        The document, next to the product. The header named the app and never
        the thing being edited, so the one piece of state a person came here for
        was the one thing the chrome did not say.

        `truncate` with a `min-w-0` parent: a long title shortens rather than
        pushing the right-hand controls off the end.
      */}
      {title !== "" && <DocumentTitle title={title} readOnly={readOnly} />}

      <div className="ml-auto flex items-center gap-2">
        {/* Leftmost of the right-hand group, because it is the only thing here
            that changes on its own — a control moving under the hand reaching
            for it is worse than one sitting past a list that grew. */}
        {selfUserId !== undefined && <PresenceRoster selfUserId={selfUserId} />}

        <>{history}</>

        {/* A viewer sees why they can't edit; an owner/editor sees who else
            can. Never both — the badge states a fact about the whole
            document, `SharePanel` is a control for changing it.

            Filled rather than outlined, because it stands exactly where the
            Share *button* stands for everyone else: two outlined pills in the
            same slot read as two controls, and this one does nothing when you
            press it. */}
        {readOnly ? (
          <Badge variant="secondary" className="h-7 shrink-0 gap-1.5 px-2.5">
            <Eye aria-hidden className="size-3.5 text-muted-foreground" />
            View only
          </Badge>
        ) : (
          <>{share}</>
        )}

        <LegendPopover />

        {account}
      </div>
    </header>
  );
}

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
  const store = useDesignStore();
  const [draft, setDraft] = useState<string | undefined>();

  const centred =
    "pointer-events-none absolute inset-x-0 flex justify-center px-40 [&>*]:pointer-events-auto";

  if (readOnly) {
    return (
      <div className={centred}>
        <span className="truncate text-base font-medium text-foreground">{title}</span>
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

  const commit = () => {
    const next = draft?.trim() ?? "";
    setDraft(undefined);
    // Blank and unchanged are both no-ops, and neither deserves a toast: one is
    // a rejection the person can see for themselves, the other is not an event.
    if (next === "" || next === title) return;

    store
      .getState()
      .dispatch({ op: "setTitle", title: next }, "renamed design", { skipUndo: true });
    toast.add({ title: "Renamed", description: `This design is now "${next}".`, type: "success" });
  };

  return (
    <div className={centred}>
      {draft === undefined ? (
        <button
          type="button"
          onClick={() => {
            setDraft(title);
          }}
          className="group/title flex min-w-0 items-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-base font-medium text-foreground transition-colors hover:bg-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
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
          onBlur={commit}
          onKeyDown={onKeyDown}
          className="min-w-0 rounded-md border border-input bg-transparent px-1.5 py-0.5 text-center text-base font-medium text-foreground transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      )}
    </div>
  );
}
