import type { ConflictChoice } from "./types.js";

export interface ConflictResolutionInput {
  localBody: string;
  serverBody: string;
}

export type ConflictResolver = (input: ConflictResolutionInput) => string;

export const keepMine: ConflictResolver = ({ localBody }) => localBody;

export const keepTheirs: ConflictResolver = ({ serverBody }) => serverBody;

export const keepBoth: ConflictResolver = ({ localBody, serverBody }) => {
  if (!localBody) return serverBody;
  if (!serverBody) return localBody;
  if (localBody === serverBody) return localBody;
  return `${localBody}\n\n${serverBody}`;
};

export const conflictResolvers: Record<ConflictChoice, ConflictResolver> = {
  "keep-mine": keepMine,
  "keep-theirs": keepTheirs,
  "keep-both": keepBoth,
};
