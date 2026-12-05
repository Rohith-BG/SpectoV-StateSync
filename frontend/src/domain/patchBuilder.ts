import DiffMatchPatch from "diff-match-patch";

const dmp = new DiffMatchPatch();

export function createPatch(fromText: string, toText: string): string {
  if (fromText === toText) return "";
  const patches = dmp.patch_make(fromText, toText);
  return dmp.patch_toText(patches);
}
