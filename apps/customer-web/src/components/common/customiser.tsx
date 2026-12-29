"use client";
import { NumberInput } from "@/components/ui/number-input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Field,
  Loading,
  Textarea,
} from "@/components/ui/kit";
import { api, ApiError, errorText } from "@/lib/api";

interface Option {
  id: string;
  label: string;
  costPaise: number;
}
interface Slot {
  id: string;
  dayNumber: number;
  kind: "STAY" | "ACTIVITY" | "TRANSFER";
  defaultOptionId: string;
  options: Option[];
}
interface Options {
  packageId: string;
  title: string;
  basePricePaise: number;
  durationDays: number;
  slots: Slot[];
}
interface Draft {
  id: string;
  selections: Record<string, string>;
  adults: number;
  children: number;
  totalPaise: number;
  breakdown: {
    totalPaise: number;
    gstPaise: number;
    steps: Array<{ label: string; amountPaise: number }>;
  };
  changes: string[];
}

const KIND: Record<Slot["kind"], string> = {
  STAY: "Stay",
  ACTIVITY: "Activity",
  TRANSFER: "Transfer",
};

/** Swap hotels, activities and transfers; the price updates from the same engine that checkout uses. */
export function Customiser({ packageId }: { packageId: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const options = useQuery({
    queryKey: ["customiser", packageId],
    queryFn: () => api<Options>(`customiser/packages/${packageId}`),
    retry: false,
  });
  const [party, setParty] = useState({ adults: 2, children: 0 });
  const [partyApplied, setPartyApplied] = useState(party);
  const [draft, setDraft] = useState<Draft>();
  const [note, setNote] = useState("");
  const draftKey = useRef("");

  const create = useMutation({
    mutationFn: (p: { adults: number; children: number }) =>
      api<Draft>("customiser/drafts", {
        method: "POST",
        body: {
          packageId,
          adults: p.adults,
          children: p.children || undefined,
        },
      }),
    onSuccess: setDraft,
  });
  const update = useMutation({
    mutationFn: (selections: Record<string, string>) =>
      api<Draft>(`customiser/drafts/${draft!.id}`, {
        method: "PUT",
        body: { selections },
      }),
    onSuccess: setDraft,
  });

  // One draft per party size; selection changes update it in place.
  useEffect(() => {
    const key = `${partyApplied.adults}/${partyApplied.children}`;
    if (!options.data || draftKey.current === key) return;
    draftKey.current = key;
    create.mutate(partyApplied);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- create is stable enough; run only on party/options change
  }, [options.data, partyApplied]);

  const book = useMutation({
    mutationFn: async () => {
      await api("cart", { method: "DELETE" });
      await api("cart/items", {
        method: "POST",
        body: {
          productType: "CUSTOM_PACKAGE",
          productId: draft!.id,
          adults: draft!.adults,
          children: draft!.children,
        },
      });
    },
    onSuccess: () => {
      // The cart was just replaced: checkout must load it, not a copy cached on an earlier visit.
      qc.removeQueries({ queryKey: ["cart"] });
      router.push("/checkout");
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401)
        router.push(
          `/login?next=${encodeURIComponent(window.location.pathname)}`,
        );
    },
  });
  const send = useMutation({
    mutationFn: () =>
      api(`customiser/drafts/${draft!.id}/send-to-consultant`, {
        method: "POST",
        body: { note: note.trim() || undefined },
      }),
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401)
        router.push(
          `/login?next=${encodeURIComponent(window.location.pathname)}`,
        );
    },
  });

  if (options.isLoading) return <Loading className="h-96" />;
  if (options.error || !options.data)
    return <Alert>{errorText(options.error)}</Alert>;
  const o = options.data;
  const days = [...new Set(o.slots.map((s) => s.dayNumber))].sort(
    (a, b) => a - b,
  );
  const choice = (s: Slot) => draft?.selections[s.id] ?? s.defaultOptionId;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        <Card className="flex flex-wrap items-end gap-3 p-4">
          <Field label="Adults">
            <NumberInput
              min={1}
              max={20}
              value={party.adults}
              onValueChange={(n) => setParty((p) => ({ ...p, adults: n }))}
              className="w-24"
            />
          </Field>
          <Field label="Children">
            <NumberInput
              min={0}
              max={20}
              value={party.children}
              onValueChange={(n) => setParty((p) => ({ ...p, children: n }))}
              className="w-24"
            />
          </Field>
          <Button
            variant="secondary"
            disabled={
              party.adults === partyApplied.adults &&
              party.children === partyApplied.children
            }
            onClick={() => setPartyApplied(party)}
          >
            Update travellers
          </Button>
        </Card>

        {days.map((day) => (
          <section
            key={day}
            aria-labelledby={`day-${day}`}
            className="space-y-3"
          >
            <h2 id={`day-${day}`} className="font-bold">
              Day {day}
            </h2>
            {o.slots
              .filter((s) => s.dayNumber === day)
              .map((s) => (
                <fieldset
                  key={s.id}
                  className="space-y-2 rounded-xl border border-border p-4"
                >
                  <legend className="px-1 text-sm font-semibold text-primary">
                    {KIND[s.kind]}
                  </legend>
                  {s.options.map((opt) => {
                    const on = choice(s) === opt.id;
                    return (
                      <label
                        key={opt.id}
                        className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${on ? "border-primary bg-primary/10" : "border-border hover:bg-surface-2"}`}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={s.id}
                            checked={on}
                            disabled={!draft || update.isPending}
                            onChange={() =>
                              update.mutate({
                                ...draft!.selections,
                                [s.id]: opt.id,
                              })
                            }
                          />
                          {opt.label}
                        </span>
                        {opt.id === s.defaultOptionId && <span className="text-muted">Included</span>}
                      </label>
                    );
                  })}
                </fieldset>
              ))}
          </section>
        ))}
      </div>

      <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
        <Card className="space-y-3 p-5">
          <h2 className="font-bold">{o.title} (your version)</h2>
          {!draft ? (
            <Loading className="h-24" />
          ) : (
            <>
              {draft.changes.length > 0 ? (
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted">
                  {draft.changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">
                  The standard itinerary. Swap anything on the left.
                </p>
              )}
              <p className="text-xs text-muted">
                A consultant confirms availability of your swaps with our
                partners after you pay.
              </p>
              {book.error &&
                !(
                  book.error instanceof ApiError && book.error.status === 401
                ) && <Alert>{errorText(book.error)}</Alert>}
              <Button
                className="w-full"
                loading={book.isPending}
                disabled={update.isPending}
                onClick={() => book.mutate()}
              >
                Continue to checkout
              </Button>
            </>
          )}
        </Card>
        <Card className="space-y-3 p-5">
          <h3 className="font-semibold">Prefer to talk it through?</h3>
          <Field label="Anything specific? (optional)">
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              className="min-h-20"
            />
          </Field>
          {send.error &&
            !(send.error instanceof ApiError && send.error.status === 401) && (
              <Alert>{errorText(send.error)}</Alert>
            )}
          {send.isSuccess && (
            <Alert tone="success">
              Sent. A consultant will call you with this plan.
            </Alert>
          )}
          <Button
            variant="secondary"
            className="w-full"
            disabled={!draft}
            loading={send.isPending}
            onClick={() => send.mutate()}
          >
            Send to a consultant
          </Button>
        </Card>
      </aside>
    </div>
  );
}
