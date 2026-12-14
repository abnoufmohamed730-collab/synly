export declare function parseProjectRef(url: string): string | null;
export declare function isLocalUrl(url: string): boolean;
export declare function evaluateSeedGuard(input: {
  url?: string;
  allowOptIn?: string;
  allowNonLocal?: string;
  allowedProjectRefs?: string[];
  productionBlocklist?: string[];
}): { ok: boolean; reason?: string; projectRef?: string | null };