/**
 * Not a test that runs. The type check fails here where a stand-in of Storybook lacks a name that
 * its module exports, and names it. Without the name, Storybook does not build.
 */

import type * as authStandIn from "../.storybook/stubs/auth";
import type * as workspaceKeyStandIn from "../.storybook/stubs/workspace-key";
import type * as auth from "@/shared/infra/auth";
import type * as workspaceKey from "@/workspace/storage/workspace-key";

type HasEachName<Missing extends never> = Missing;

export type AuthHasEachName = HasEachName<Exclude<keyof typeof auth, keyof typeof authStandIn>>;

export type WorkspaceKeyHasEachName = HasEachName<
  Exclude<keyof typeof workspaceKey, keyof typeof workspaceKeyStandIn>
>;
