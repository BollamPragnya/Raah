"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Badge, Button, Card, Field, Input, Skeleton } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { date } from "@/lib/format";
import { confirmDialog, promptDialog } from "@/components/ui/confirm";

interface Departure {
  departureId: string;
  date: string;
  status: "OPEN" | "CLOSED" | "CANCELLED";
  available: number;
  moreThanCap: boolean;
  lowStock: boolean;
}

const iso = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** Dated, bookable departures of a package, experience or cruise sailing (this is what customers pick on the storefront). */
export function Departures({ itemType, itemId }: { itemType: "PACKAGE" | "EXPERIENCE" | "CRUISE"; itemId: string }) {
  const qc = useQueryClient();
  const { can } = useSession();
  const writable = can("ADMIN", "OPS_MANAGER");
  const key = ["departures", itemType, itemId];
  const list = useQuery({ queryKey: key, queryFn: () => api<Departure[]>("availability", { query: { itemType, itemId, from: iso(0), to: iso(390) } }) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  const [day, setDay] = useState(iso(30));
  const [seats, setSeats] = useState("20");
  const create = useMutation({
    mutationFn: () => api("admin/inventory/departures", { method: "POST", body: { itemType, itemId, date: day, total: Number(seats) } }),
    onSuccess: refresh,
  });
  const setStatus = useMutation({ mutationFn: (v: { id: string; status: string }) => api(`admin/inventory/departures/${v.id}/status`, { method: "PUT", body: { status: v.status } }), onSuccess: refresh });
  const resize = useMutation({
    mutationFn: async (id: string) => {
      const total = await promptDialog({ title: "Change seats", label: "Total seats for this departure (including already sold or held)", type: "number", confirmLabel: "Save seats" });
      if (total === null || total.trim() === "" || Number.isNaN(Number(total))) return Promise.resolve();
      return api(`admin/inventory/departures/${id}/capacity`, { method: "PUT", body: { total: Number(total) } });
    },
    onSuccess: refresh,
  });

  return (
    <Card className="space-y-4 p-5">
      <h2 className="font-semibold">Departures</h2>
      <p className="text-xs text-muted">
        Customers can only book dates listed here. Seat counts are capped at 10 in this view; the storefront shows the same.
        {(itemType === "PACKAGE" || itemType === "EXPERIENCE") && ` With no open dates, customers book this ${itemType === "PACKAGE" ? "package" : "experience"} with dates to be confirmed and may give a preferred date.`}
      </p>
      {list.isLoading ? (
        <Skeleton className="h-24" />
      ) : list.error ? (
        <Alert>{errorText(list.error)}</Alert>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {list.data?.length === 0 && <li className="py-2 text-muted">No upcoming departures.</li>}
          {list.data?.map((d) => (
            <li key={d.departureId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-medium">{date(d.date)}</span>{" "}
                <span className="text-muted">
                  {d.available}
                  {d.moreThanCap ? "+" : ""} seats left
                </span>{" "}
                <Badge tone={d.status === "OPEN" ? "success" : d.status === "CLOSED" ? "warning" : "danger"}>{d.status.toLowerCase()}</Badge>
              </span>
              {writable && (
                <span className="flex gap-2">
                  <Button variant="ghost" onClick={() => resize.mutate(d.departureId)}>
                    Set seats
                  </Button>
                  {d.status !== "OPEN" && (
                    <Button variant="ghost" onClick={() => setStatus.mutate({ id: d.departureId, status: "OPEN" })}>
                      Reopen
                    </Button>
                  )}
                  {d.status === "OPEN" && (
                    <Button variant="ghost" onClick={() => setStatus.mutate({ id: d.departureId, status: "CLOSED" })}>
                      Close sales
                    </Button>
                  )}
                  {d.status !== "CANCELLED" && (
                    <Button variant="ghost" className="text-danger" onClick={async () => (await confirmDialog("Cancel this departure? Existing bookings are not refunded automatically.")) && setStatus.mutate({ id: d.departureId, status: "CANCELLED" })}>
                      Cancel
                    </Button>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {(create.error || setStatus.error || resize.error) && <Alert>{errorText(create.error ?? setStatus.error ?? resize.error)}</Alert>}
      {writable && (
        <form
          className="flex flex-wrap items-end gap-3 border-t border-border pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Field label="Date">
            <Input type="date" required min={iso(0)} value={day} onChange={(e) => setDay(e.target.value)} />
          </Field>
          <Field label="Seats">
            <Input type="number" required min={0} max={100000} value={seats} onChange={(e) => setSeats(e.target.value)} className="w-28" />
          </Field>
          <Button type="submit" loading={create.isPending}>
            Add departure
          </Button>
        </form>
      )}
    </Card>
  );
}
