"use client";

import { useEffect, useState } from "react";

import { saveAsFile } from "@/components/designs/save-as-file";
import { Button } from "@/components/ui/button";
import {
  createLocalDesignsBackup,
  migrateToEncryption,
  readEncryptionState,
} from "@/workspace/storage/encryption-migration";

import type { LocalStore } from "@/workspace/local-store";

/**
 * The one-time encryption of an account's local designs kept before ADR-047, which starts only
 * after the user downloads a copy. A store with nothing to encrypt is sealed with no question.
 */

type Step =
  | { kind: "reading" }
  | { kind: "done" }
  | { kind: "offered" }
  | { kind: "encrypting" }
  | { kind: "failed"; message: string };

interface EncryptLocalDesignsProps {
  store: LocalStore;
}

const toMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const toBackupName = (date: Date): string =>
  `kzkt-local-designs-${date.toISOString().slice(0, 10)}.tar`;

export function EncryptLocalDesigns({ store }: EncryptLocalDesignsProps) {
  const [step, setStep] = useState<Step>({ kind: "reading" });
  const { workspaceId } = store;

  useEffect(() => {
    const mounted = { isCurrent: true };
    const readStep = async (): Promise<Step> => {
      const state = await readEncryptionState(workspaceId);
      if (state.kind === "plain-files") return { kind: "offered" };
      if (state.kind === "encrypted-only")
        await migrateToEncryption(workspaceId, "nothing-to-copy");
      return { kind: "done" };
    };
    readStep()
      .catch((error: unknown) => ({ kind: "failed" as const, message: toMessage(error) }))
      .then((next) => {
        if (mounted.isCurrent) setStep(next);
      });
    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId]);

  const handleBackUpAndEncrypt = async () => {
    setStep({ kind: "encrypting" });
    try {
      const now = new Date();
      const backup = await createLocalDesignsBackup(workspaceId, Math.floor(now.getTime() / 1000));
      saveAsFile(backup, toBackupName(now));
      await migrateToEncryption(workspaceId, "downloaded");
      setStep({ kind: "done" });
    } catch (error) {
      setStep({ kind: "failed", message: toMessage(error) });
    }
  };

  if (step.kind === "reading" || step.kind === "done") return null;

  if (step.kind === "failed") {
    return (
      <p role="alert" className="py-4 text-sm leading-relaxed text-destructive">
        Could not encrypt your local designs: {step.message} A file that is not encrypted yet still
        opens, and the next visit tries again.
      </p>
    );
  }

  const isEncrypting = step.kind === "encrypting";
  const label = isEncrypting ? "Encrypting…" : "Download a copy and encrypt";
  const handleClick = () => {
    void handleBackUpAndEncrypt();
  };

  return (
    <section
      aria-labelledby="encrypt-local-designs"
      className="my-6 rounded-md border border-border p-4 text-sm leading-relaxed"
    >
      <h2 id="encrypt-local-designs" className="font-medium">
        Encrypt your local designs
      </h2>
      <p className="mt-2 text-muted-foreground">
        Your local designs in this browser are from before they were encrypted. First download a
        copy: one tar archive, with a folder for each repository and its history. Then this browser
        encrypts them, and it needs this account&rsquo;s sign-in to read them.
      </p>
      <Button className="mt-4" disabled={isEncrypting} onClick={handleClick}>
        {label}
      </Button>
    </section>
  );
}
