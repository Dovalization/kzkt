"use client";

import { useEffect, useState } from "react";

import { saveAsFile } from "@/components/designs/save-as-file";
import { Button } from "@/components/ui/button";
import { FailureMessage } from "@/components/ui/failure-message";
import { FailureAction } from "@/components/workspace/failure-action";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { plural } from "@/shared/lib/format";
import {
  buildLocalDesignsBackup,
  listUnreadableRepositories,
  migrateToEncryption,
  readEncryptionState,
  removeUnreadableRepositories,
  writeCurrentKeySeal,
} from "@/workspace/storage/encryption-migration";
import { announceWorkspaceChanged } from "@/workspace/storage/workspace-changed";

import type { AppError } from "@/shared/errors/app-error";
import type { LocalStore } from "@/workspace/local-store";

type Step =
  | { kind: "reading" }
  | { kind: "done" }
  | { kind: "offered" }
  | { kind: "encrypting" }
  | { kind: "other-key"; count: number }
  | { kind: "confirming-removal"; count: number }
  | { kind: "removing" }
  | { kind: "removed"; count: number }
  | { kind: "failed"; title: string; error: AppError; note?: string };

interface EncryptLocalDesignsProps {
  store: LocalStore;
}

const ENCRYPT_FAILED = {
  kind: "failed" as const,
  title: "Could not encrypt your local designs",
  note: "A design that is not encrypted yet still opens.",
};

const toBackupName = (date: Date): string =>
  `kzkt-local-designs-${date.toISOString().slice(0, 10)}.tar`;

const toDesignCount = (count: number): string => plural(count, "design", "designs");

interface RemoveSealedDesignsProps {
  step:
    | { kind: "other-key"; count: number }
    | { kind: "confirming-removal"; count: number }
    | { kind: "removing" };
  onAsk: (count: number) => void;
  onKeep: (count: number) => void;
  onRemove: () => void;
}

export function EncryptLocalDesigns({ store }: EncryptLocalDesignsProps) {
  const [step, setStep] = useState<Step>({ kind: "reading" });
  const [attemptCount, setAttemptCount] = useState(0);
  const { workspaceId } = store;

  useEffect(() => {
    const mounted = { isCurrent: true };
    const readStep = async (): Promise<Step> => {
      const state = await readEncryptionState(workspaceId);
      if (state.kind === "plain-files") return { kind: "offered" };
      if (state.kind === "other-key") {
        const { length: count } = await listUnreadableRepositories(workspaceId);
        // A store with nothing left that the key cannot open only needs its seal renewed.
        if (count > 0) return { kind: "other-key", count };
        await writeCurrentKeySeal(workspaceId);
        return { kind: "done" };
      }
      if (state.kind === "encrypted-only")
        await migrateToEncryption(workspaceId, "nothing-to-copy");
      return { kind: "done" };
    };
    readStep()
      .catch((error: unknown) => ({ ...ENCRYPT_FAILED, error: readCaughtError(error) }))
      .then((next) => {
        if (mounted.isCurrent) setStep(next);
      });
    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, attemptCount]);

  const handleBackUpAndEncrypt = async () => {
    setStep({ kind: "encrypting" });
    try {
      const now = new Date();
      const backup = await buildLocalDesignsBackup(workspaceId, Math.floor(now.getTime() / 1000));
      saveAsFile(backup, toBackupName(now));
      await migrateToEncryption(workspaceId, "downloaded");
      setStep({ kind: "done" });
    } catch (error) {
      setStep({ ...ENCRYPT_FAILED, error: readCaughtError(error) });
    }
  };

  const handleRemoveUnreadable = async () => {
    setStep({ kind: "removing" });
    try {
      const count = await removeUnreadableRepositories(workspaceId);
      announceWorkspaceChanged();
      setStep({ kind: "removed", count });
    } catch (error) {
      const title = "Could not remove the designs";
      setStep({ kind: "failed", title, error: readCaughtError(error) });
    }
  };

  if (step.kind === "reading" || step.kind === "done") return null;

  if (step.kind === "removed") {
    return (
      <p role="status" className="py-4 text-sm text-muted-foreground">
        Removed {toDesignCount(step.count)}.
      </p>
    );
  }

  const isSealedNotice =
    step.kind === "other-key" || step.kind === "confirming-removal" || step.kind === "removing";
  if (isSealedNotice) {
    return (
      <section
        aria-labelledby="sealed-with-earlier-key"
        className="my-6 rounded-md border border-border p-4 text-sm leading-relaxed"
      >
        <h2 id="sealed-with-earlier-key" className="text-base font-semibold">
          Your local designs are sealed with an earlier key
        </h2>
        <p className="mt-2 text-muted-foreground">
          These designs were sealed with an earlier key, and this browser can&rsquo;t read them. The
          server&rsquo;s key has changed. If it changes back, this browser can read them again. A
          design that was pushed to a remote keeps its copy there.
        </p>
        <RemoveSealedDesigns
          step={step}
          onAsk={(count) => {
            setStep({ kind: "confirming-removal", count });
          }}
          onKeep={(count) => {
            setStep({ kind: "other-key", count });
          }}
          onRemove={() => {
            void handleRemoveUnreadable();
          }}
        />
      </section>
    );
  }

  if (step.kind === "failed") {
    const handleRetry = () => {
      setStep({ kind: "reading" });
      setAttemptCount(attemptCount + 1);
    };
    const tryAgain = (
      <Button variant="outline" size="sm" onClick={handleRetry}>
        Try again
      </Button>
    );
    const action = <FailureAction error={step.error} controls={{ retry: tryAgain }} />;
    return (
      <div className="my-6 flex flex-col gap-2">
        <FailureMessage title={step.title} error={step.error} action={action} />
        {step.note && <p className="text-sm text-muted-foreground">{step.note}</p>}
      </div>
    );
  }

  const isEncrypting = step.kind === "encrypting";
  const label = isEncrypting ? "Encrypting…" : "Download a backup and encrypt";
  const handleClick = () => {
    void handleBackUpAndEncrypt();
  };

  return (
    <section
      aria-labelledby="encrypt-local-designs"
      className="my-6 rounded-md border border-border p-4 text-sm leading-relaxed"
    >
      <h2 id="encrypt-local-designs" className="text-base font-semibold">
        Encrypt your local designs
      </h2>
      <p className="mt-2 text-muted-foreground">
        Your local designs in this browser are from before they were encrypted. First download a
        backup: one file, with a folder for each repository and its history. Then this browser
        encrypts them, and it needs this account&rsquo;s sign-in to read them.
      </p>
      <Button className="mt-4" disabled={isEncrypting} onClick={handleClick}>
        {label}
      </Button>
    </section>
  );
}

function RemoveSealedDesigns({ step, onAsk, onKeep, onRemove }: RemoveSealedDesignsProps) {
  if (step.kind === "removing") {
    return (
      <Button className="mt-4" disabled>
        Removing…
      </Button>
    );
  }

  const { count } = step;
  if (step.kind === "other-key") {
    return (
      <Button
        className="mt-4"
        variant="outline"
        onClick={() => {
          onAsk(count);
        }}
      >
        Remove these designs
      </Button>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-3">
      <p>Remove {toDesignCount(count)} from this browser? Nothing can bring them back.</p>
      <div className="flex gap-2">
        <Button variant="destructive" onClick={onRemove}>
          Remove
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            onKeep(count);
          }}
        >
          Keep
        </Button>
      </div>
    </div>
  );
}
