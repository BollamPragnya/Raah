"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { RotateCcw, Save } from "lucide-react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Skeleton, cx } from "@/components/ui/kit";
import { NAV } from "@/components/shell/shell";
import { api, errorText } from "@/lib/api";
import { statusLabel } from "@/lib/format";
import { ALWAYS_VISIBLE, TAB_SERVICE, type TabOverride } from "@/lib/site-access";
import { confirmDialog } from "@/components/ui/confirm";

interface ServiceRow {
  key: string;
  label: string;
  enabled: boolean;
}

function Checkbox({ on, label, onChange, busy }: { on: boolean; label: string; onChange: (next: boolean) => void; busy?: boolean }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={on}
      disabled={busy}
      onChange={(e) => onChange(e.target.checked)}
      className="size-5 cursor-pointer rounded accent-[var(--primary)] disabled:cursor-wait disabled:opacity-60"
    />
  );
}

function Switch({ on, label, onChange, busy }: { on: boolean; label: string; onChange: (next: boolean) => void; busy?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={() => onChange(!on)}
      className={cx("relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60", on ? "bg-primary" : "bg-border")}
    >
      <span className={cx("absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200", on && "translate-x-5")} />
    </button>
  );
}

/** Appears once something is changed: nothing is stored until Save changes is pressed. */
function SaveBar({ count, saving, saved, onSave, onDiscard }: { count: number; saving: boolean; saved: boolean; onSave: () => void; onDiscard: () => void }) {
  return (
    <div className={cx("flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-card transition-colors", count > 0 ? "border-primary/40 bg-primary-soft" : "border-border bg-surface")}>
      <p className="text-sm font-medium" role="status">
        {count > 0 ? `${count} unsaved ${count === 1 ? "change" : "changes"}` : saved ? "All changes saved" : "No changes yet"}
      </p>
      <span className="flex gap-2">
        <Button variant="ghost" disabled={count === 0 || saving} onClick={onDiscard}>
          Discard
        </Button>
        <Button disabled={count === 0} loading={saving} onClick={onSave}>
          <Save className="size-4" aria-hidden /> Save changes
        </Button>
      </span>
    </div>
  );
}

function Services() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-services"], queryFn: () => api<ServiceRow[]>("admin/services") });
  // key -> the value the admin wants, for services changed but not yet saved.
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [saved, setSaved] = useState(false);
  const value = (s: ServiceRow) => draft[s.key] ?? s.enabled;
  const changed = (q.data ?? []).filter((s) => value(s) !== s.enabled);
  const save = useMutation({
    mutationFn: () => Promise.all(changed.map((s) => api(`admin/services/${s.key}`, { method: "PUT", body: { enabled: value(s) } }))),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin-services"] });
      qc.invalidateQueries({ queryKey: ["site-services"] });
      setDraft({});
      setSaved(true);
    },
  });
  const on = (q.data ?? []).filter(value).length;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">Services we provide</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted">Switch a service off to remove it from the website menu, footer and pages, and from the matching admin tabs. Nothing is deleted, and it reaches the website within about a minute after you save.</p>
        </div>
        {q.data && <Badge tone="info">{on} of {q.data.length} on</Badge>}
      </div>
      <SaveBar count={changed.length} saving={save.isPending} saved={saved} onSave={() => save.mutate()} onDiscard={() => setDraft({})} />
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {q.data?.map((s) => {
            const tabs = Object.entries(TAB_SERVICE).filter(([, k]) => k === s.key).length;
            const enabled = value(s);
            return (
              <div key={s.key} className={cx("flex items-center justify-between gap-3 rounded-2xl border p-4 transition-colors", enabled ? "border-primary/30 bg-primary-soft/50" : "border-border bg-surface", enabled !== s.enabled && "ring-2 ring-primary/50")}>
                <div className="min-w-0">
                  <p className="truncate font-semibold">{s.label}</p>
                  <p className={cx("mt-0.5 text-xs font-medium", enabled ? "text-primary-ink" : "text-muted")}>
                    {enabled ? "Live on the website" : "Hidden everywhere"}
                    {tabs > 0 && ` · ${tabs} admin ${tabs === 1 ? "tab" : "tabs"}`}
                  </p>
                </div>
                <Switch
                  on={enabled}
                  label={`${s.label} service`}
                  busy={save.isPending}
                  onChange={(next) => {
                    setSaved(false);
                    setDraft((d) => ({ ...d, [s.key]: next }));
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
      {(q.error || save.error) && <Alert>{errorText(q.error ?? save.error)}</Alert>}
    </section>
  );
}

function Access() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["tab-access"], queryFn: () => api<{ roles: string[]; overrides: TabOverride[] }>("admin/access/tabs") });
  const services = useQuery({ queryKey: ["admin-services"], queryFn: () => api<ServiceRow[]>("admin/services") });
  const off = new Set((services.data ?? []).filter((s) => !s.enabled).map((s) => s.key));
  const roles = q.data?.roles ?? [];
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => !ALWAYS_VISIBLE.has(i.href)) })).filter((g) => g.items.length > 0);
  const items = groups.flatMap((g) => g.items);

  type Item = { href: string; roles: string[] };
  const cellKey = (role: string, tab: string) => `${role}|${tab}`;
  // Ticked = the role sees the tab: its built-in default unless an admin changed it.
  const stored = (role: string, item: Item) => q.data?.overrides.find((o) => o.role === role && o.tab === item.href)?.enabled ?? item.roles.includes(role);
  // Ticks changed but not yet saved, keyed role|tab.
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [done, setDone] = useState(false);
  const value = (role: string, item: Item) => draft[cellKey(role, item.href)] ?? stored(role, item);
  const changes = roles.flatMap((r) => items.filter((i) => value(r, i) !== stored(r, i)).map((i) => ({ role: r, item: i, next: value(r, i) })));

  const save = useMutation({
    // Back to the built-in default clears the stored override; anything else is stored.
    mutationFn: () => Promise.all(changes.map((c) => api("admin/access/tabs", { method: "PUT", body: { role: c.role, tab: c.item.href, enabled: c.next === c.item.roles.includes(c.role) ? null : c.next } }))),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["tab-access"] });
      qc.invalidateQueries({ queryKey: ["my-tab-access"] });
      setDraft({});
      setDone(true);
    },
  });
  const change = (role: string, item: Item, next: boolean) => {
    setDone(false);
    setDraft((d) => ({ ...d, [cellKey(role, item.href)]: next }));
  };
  // How many tabs each role will see once saved.
  const summary = (role: string) => ({ shown: items.filter((i) => value(role, i)).length, total: items.length });
  const resetAll = () => {
    setDone(false);
    setDraft(Object.fromEntries(roles.flatMap((r) => items.map((i) => [cellKey(r, i.href), i.roles.includes(r)]))));
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">Who sees which tab</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            Tick the tabs each role should see, then press Save changes. Boxes start ticked for what a role has today; untick to hide a tab, or tick an extra one to give that role the tab and its data. Super admins see everything, and My profile, Security and this page can&apos;t be hidden.
          </p>
        </div>
        <Button variant="ghost" onClick={async () => (await confirmDialog("Set every box back to its default? You still need to press Save changes.")) && resetAll()}>
          <RotateCcw className="size-4" aria-hidden /> Reset to defaults
        </Button>
      </div>
      <SaveBar count={changes.length} saving={save.isPending} saved={done} onSave={() => save.mutate()} onDiscard={() => setDraft({})} />
      {q.isLoading ? (
        <Skeleton className="h-96" />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-10 border-b border-border bg-surface px-5 py-4 text-left align-bottom text-xs font-bold uppercase tracking-wider text-muted">Menu tab</th>
                  {roles.map((r) => {
                    const s = summary(r);
                    return (
                      <th key={r} className="border-b border-border bg-surface px-3 py-4 text-center align-bottom">
                        <span className="block text-[13px] font-bold">{statusLabel(r)}</span>
                        <span className="mt-1 inline-block rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary-ink">
                          {s.shown} of {s.total} tabs
                        </span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g.group}>
                  <tr>
                    <th colSpan={roles.length + 1} className="border-b border-border bg-surface-2 px-5 py-2 text-left text-[11px] font-bold uppercase tracking-widest text-muted">
                      {g.title}
                    </th>
                  </tr>
                  {g.items.map((i) => {
                    const serviceOff = TAB_SERVICE[i.href] && off.has(TAB_SERVICE[i.href]!);
                    return (
                      <tr key={i.href} className="group">
                        <td className="sticky left-0 border-b border-border bg-surface px-5 py-3 group-hover:bg-primary-soft/40">
                          <span className="flex items-center gap-3 font-medium">
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                              <i.icon size={16} aria-hidden />
                            </span>
                            {i.label}
                            {serviceOff && <Badge tone="warning">Service off</Badge>}
                          </span>
                        </td>
                        {roles.map((r) => (
                          <td key={r} className={cx("border-b border-border px-3 py-3 text-center group-hover:bg-primary-soft/40", value(r, i) !== stored(r, i) && "bg-primary-soft")}>
                            <span className="inline-flex items-center justify-center">
                              <Checkbox on={value(r, i)} label={`${i.label} for ${statusLabel(r)}`} busy={save.isPending} onChange={(next) => change(r, i, next)} />
                            </span>
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </div>
        </Card>
      )}
      {(q.error || save.error) && <Alert>{errorText(q.error ?? save.error)}</Alert>}
    </section>
  );
}

export default function SiteAccessPage() {
  return (
    <div className="space-y-10">
      <PageHeader title="Services & access" subtitle="Choose which services are offered and which menu tabs each team sees." />
      <Services />
      <Access />
    </div>
  );
}
