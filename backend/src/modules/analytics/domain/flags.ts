import { createHash } from 'node:crypto';

/** Stable bucket in [0, 10000) for (salt, subject): the same subject always lands in the same place. */
export function bucket(salt: string, subject: string): number {
  return createHash('sha256').update(`${salt}:${subject}`).digest().readUInt32BE(0) % 10_000;
}

export interface FlagDef {
  key: string;
  enabled: boolean;
  rolloutPct: number; // 0-100
  rules?: { userIds?: string[]; roles?: string[] } | null;
}

export interface Subject {
  /** Stable id: the user id when signed in, else the anonymous id. */
  id: string;
  userId?: string;
  roles?: string[];
}

/**
 * A flag is on if it is enabled and either the subject is on the allowlist
 * (user or role) or falls inside the percentage rollout. Rolling out 10% -> 50%
 * only ever ADDS subjects: nobody flips back off.
 */
export function flagOn(f: FlagDef, subject: Subject): boolean {
  if (!f.enabled) return false;
  if (subject.userId && f.rules?.userIds?.includes(subject.userId)) return true;
  if (subject.roles && f.rules?.roles?.some((r) => subject.roles!.includes(r))) return true;
  if (f.rolloutPct >= 100) return true;
  if (f.rolloutPct <= 0) return false;
  return bucket(`flag:${f.key}`, subject.id) < f.rolloutPct * 100;
}

export interface Variant {
  key: string;
  weight: number;
}

export interface ExperimentDef {
  key: string;
  variants: Variant[];
  trafficPct: number;
  status: 'DRAFT' | 'RUNNING' | 'STOPPED';
}

/** undefined = not in the experiment (not running, outside the traffic slice, or no subject). */
export function assignVariant(e: ExperimentDef, subjectId: string): string | undefined {
  if (e.status !== 'RUNNING' || !subjectId) return undefined;
  if (bucket(`exp-traffic:${e.key}`, subjectId) >= e.trafficPct * 100) return undefined;
  const total = e.variants.reduce((s, v) => s + v.weight, 0);
  if (total <= 0) return undefined;
  // Independent hash for the arm so traffic gating and arm choice are uncorrelated.
  const point = (bucket(`exp-arm:${e.key}`, subjectId) / 10_000) * total;
  let acc = 0;
  for (const v of e.variants) {
    acc += v.weight;
    if (point < acc) return v.key;
  }
  return e.variants[e.variants.length - 1]!.key;
}

export function validateExperiment(e: Pick<ExperimentDef, 'variants' | 'trafficPct'>): string | undefined {
  if (e.variants.length < 2) return 'An experiment needs at least two variants';
  if (new Set(e.variants.map((v) => v.key)).size !== e.variants.length) return 'Variant keys must be unique';
  if (e.variants.some((v) => !(v.weight > 0))) return 'Variant weights must be positive';
  if (e.trafficPct < 0 || e.trafficPct > 100) return 'trafficPct must be 0-100';
  return undefined;
}
