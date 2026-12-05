import DiffMatchPatch from "diff-match-patch";

export type PatchApplyResult = { clean: true; body: string } | { clean: false };

export interface PatchMerger {
  apply(patchText: string, targetBody: string): PatchApplyResult;
}

export class DiffMatchPatchMerger implements PatchMerger {
  private readonly dmp = new DiffMatchPatch();

  apply(patchText: string, targetBody: string): PatchApplyResult {
    if (!patchText) {
      return { clean: true, body: targetBody };
    }

    let patches: unknown[];
    try {
      patches = this.dmp.patch_fromText(patchText);
    } catch {
      return { clean: false };
    }

    if (patches.length === 0) {
      return { clean: false };
    }

    const [nextBody, results] = this.dmp.patch_apply(patches, targetBody);
    const allApplied = results.length === patches.length && results.every(Boolean);
    if (!allApplied) {
      return { clean: false };
    }

    return { clean: true, body: nextBody };
  }
}
