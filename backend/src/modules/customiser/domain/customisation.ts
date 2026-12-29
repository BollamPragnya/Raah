/**
 * A package as a graph of day slots (stay / activity / transfer), each with a
 * default choice and the swaps the operator allows. Option `costPaise` is the
 * per-traveller cost of that choice; the package base price includes the
 * DEFAULT choices, so a swap costs (chosen - default).
 */
export interface GraphOption {
  id: string;
  label: string;
  refType?: string;
  refId?: string;
  costPaise: number;
}

export interface GraphSlot {
  id: string;
  dayNumber: number;
  kind: 'STAY' | 'ACTIVITY' | 'TRANSFER';
  defaultOptionId: string;
  options: GraphOption[];
}

export interface CustomisationGraph {
  slots: GraphSlot[];
}

export type Selections = Record<string, string>; // slotId -> optionId

export class SelectionError extends Error {
  constructor(readonly issues: string[]) {
    super(issues.join('; '));
  }
}

/** The package as sold: every slot on its default. */
export const defaultSelections = (g: CustomisationGraph): Selections => Object.fromEntries(g.slots.map((s) => [s.id, s.defaultOptionId]));

/**
 * Fills defaults for untouched slots and rejects anything the graph does not
 * allow (unknown slot, unknown option, an option from a different slot).
 */
export function normaliseSelections(g: CustomisationGraph, requested: Selections): Selections {
  const issues: string[] = [];
  const slotIds = new Set(g.slots.map((s) => s.id));
  for (const [slotId, optionId] of Object.entries(requested)) {
    const slot = g.slots.find((s) => s.id === slotId);
    if (!slot) issues.push(`Unknown slot "${slotId}"`);
    else if (!slot.options.some((o) => o.id === optionId)) issues.push(`"${optionId}" is not an allowed choice for ${slotId}`);
  }
  if (issues.length) throw new SelectionError(issues);
  const out = defaultSelections(g);
  for (const [slotId, optionId] of Object.entries(requested)) if (slotIds.has(slotId)) out[slotId] = optionId;
  return out;
}

/** Per-traveller price change versus the package as sold (negative = cheaper). */
export function perTravellerDelta(g: CustomisationGraph, selections: Selections): number {
  let delta = 0;
  for (const s of g.slots) {
    const chosen = s.options.find((o) => o.id === selections[s.id]) ?? s.options.find((o) => o.id === s.defaultOptionId)!;
    const base = s.options.find((o) => o.id === s.defaultOptionId)!;
    delta += chosen.costPaise - base.costPaise;
  }
  return delta;
}

/** A validated graph: defaults exist, ids are unique, nothing negative. Run on admin save. */
export function validateGraph(g: CustomisationGraph): string[] {
  const issues: string[] = [];
  const slotIds = new Set<string>();
  for (const s of g.slots) {
    if (slotIds.has(s.id)) issues.push(`Duplicate slot id ${s.id}`);
    slotIds.add(s.id);
    const ids = new Set<string>();
    for (const o of s.options) {
      if (ids.has(o.id)) issues.push(`Slot ${s.id}: duplicate option ${o.id}`);
      ids.add(o.id);
      if (o.costPaise < 0) issues.push(`Slot ${s.id}: option ${o.id} has a negative cost`);
    }
    if (!ids.has(s.defaultOptionId)) issues.push(`Slot ${s.id}: default option ${s.defaultOptionId} is not among its options`);
  }
  return issues;
}

/** Human summary of what differs from the standard itinerary (for the consultant hand-off). */
export function describeChanges(g: CustomisationGraph, selections: Selections): string[] {
  const out: string[] = [];
  for (const s of g.slots) {
    if (selections[s.id] === s.defaultOptionId) continue;
    const chosen = s.options.find((o) => o.id === selections[s.id]);
    const base = s.options.find((o) => o.id === s.defaultOptionId);
    if (chosen && base) out.push(`Day ${s.dayNumber} ${s.kind.toLowerCase()}: ${base.label} -> ${chosen.label}`);
  }
  return out;
}
