declare module "diff-match-patch" {
  export default class DiffMatchPatch {
    patch_make(a: string, b: string): unknown[];
    patch_toText(patches: unknown[]): string;
    patch_fromText(text: string): unknown[];
    patch_apply(patches: unknown[], text: string): [string, boolean[]];
  }
}
