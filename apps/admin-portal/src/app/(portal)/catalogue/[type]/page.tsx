"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { notFound, useRouter } from "next/navigation";
import { use, useState } from "react";
import { DataTable, PageHeader, Pager } from "@/components/ui/data";
import { Alert, Badge, Button, Input, Select } from "@/components/ui/kit";
import { useValidatedSearch } from "@/hooks/use-validated-search";
import { api, errorText } from "@/lib/api";
import { EDITABLE } from "@/lib/cms";
import { dateTime, rupees, statusLabel } from "@/lib/format";

const VALIDATED_SEARCH = ["packages", "experiences", "destinations", "pages"];
const SEARCH_KIND = { pages: "page" } as const;
import { confirmDialog } from "@/components/ui/confirm";

const TYPES = ["packages", "experiences", "events", "destinations", "collections", "pages"] as const;

interface Row {
  id: string;
  slug: string;
  basePricePaise?: number | null;
  title?: string;
  name?: string;
  status: string;
  updatedAt: string;
}

const TONE: Record<string, "success" | "warning" | "neutral"> = { PUBLISHED: "success", DRAFT: "warning", ARCHIVED: "neutral" };

export default function CataloguePage({ params }: { params: Promise<{ type: string }> }) {
  const { type } = use(params);
  if (!(TYPES as readonly string[]).includes(type)) notFound();
  const qc = useQueryClient();
  const router = useRouter();
  const editable = (EDITABLE as readonly string[]).includes(type) || type === "pages";
  const validated = VALIDATED_SEARCH.includes(type);
  const [plainQ, setPlainQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const search = useValidatedSearch(SEARCH_KIND[type as keyof typeof SEARCH_KIND] ?? "content", "", () => setPage(1));
  const q = validated ? search.applied : plainQ;
  const list = useQuery({
    queryKey: ["content", type, q, status, page],
    queryFn: () => api<{ items: Row[]; total: number; pageSize: number }>(`admin/content/${type}`, { query: { q: q || undefined, status: status || undefined, page } }),
  });
  const act = useMutation({
    mutationFn: (v: { id: string; action: "publish" | "unpublish" | "delete" }) =>
      v.action === "delete" ? api(`admin/content/${type}/${v.id}`, { method: "DELETE" }) : api(`admin/content/${type}/${v.id}/${v.action}`, { method: "POST", body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content", type] }),
  });

  return (
    <div>
      <PageHeader title={statusLabel(type)} actions={editable && (
          <Link href={`/catalogue/${type}/new`} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-fg hover:bg-primary-hover">
            New {type.replace(/s$/, "")}
          </Link>
        )}>
        {validated ? (
          <Input aria-label="Search" placeholder="Search by title" {...search.inputProps} className="w-52" />
        ) : (
          <Input aria-label="Search" placeholder="Search by title" value={plainQ} onChange={(e) => { setPlainQ(e.target.value); setPage(1); }} className="w-52" />
        )}
        <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Not archived</option>
          <option value="DRAFT">Drafts</option>
          <option value="PUBLISHED">Published</option>
          <option value="ARCHIVED">Archived</option>
        </Select>
        {validated && search.error && <p className="w-full text-xs text-danger" role="alert">{search.error}</p>}
      </PageHeader>
      {act.error && <div className="mb-4"><Alert>{errorText(act.error)}</Alert></div>}
      <DataTable
        rows={list.data?.items}
        loading={list.isLoading}
        error={list.error}
        rowKey={(r) => r.id}
        onRow={editable ? (r) => router.push(`/catalogue/${type}/${r.id}`) : undefined}
        empty="Nothing here"
        columns={[
          { header: "Title", cell: (r) => <span className="font-medium">{r.title ?? r.name ?? r.slug}</span> },
          ...(["packages", "experiences", "events"].includes(type) ? [{ header: "Price", cell: (r: Row) => <span className="whitespace-nowrap font-semibold">{r.basePricePaise != null ? rupees(r.basePricePaise) : "Not set"}</span> }] : []),
          { header: "Updated", cell: (r) => dateTime(r.updatedAt) },
          { header: "Status", cell: (r) => <Badge tone={TONE[r.status] ?? "neutral"}>{statusLabel(r.status)}</Badge> },
          {
            header: "Actions",
            cell: (r) => {
              const busy = (a: string) => act.isPending && act.variables?.id === r.id && act.variables?.action === a;
              const stop = (e: React.MouseEvent) => e.stopPropagation();
              return (
                <div className="flex items-center gap-1" onClick={stop}>
                  {editable && r.status !== "ARCHIVED" && (
                    <Link href={`/catalogue/${type}/${r.id}`} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-primary-ink hover:bg-primary-soft">
                      Edit
                    </Link>
                  )}
                  {r.status === "PUBLISHED" && (
                    <Button variant="ghost" loading={busy("unpublish")} onClick={async () => { if ((await confirmDialog("Take this off the live site?"))) act.mutate({ id: r.id, action: "unpublish" }); }}>
                      Unpublish
                    </Button>
                  )}
                  {r.status === "DRAFT" && (
                    <Button variant="secondary" loading={busy("publish")} onClick={() => act.mutate({ id: r.id, action: "publish" })}>
                      Publish
                    </Button>
                  )}
                  {r.status !== "ARCHIVED" && (
                    <Button
                      variant="ghost"
                      className="text-danger"
                      loading={busy("delete")}
                      onClick={async () => {
                        const live = r.status === "PUBLISHED" ? " It will also come off the live site." : "";
                        if ((await confirmDialog(`Delete "${r.title ?? r.name ?? r.slug}"?${live} Past bookings keep their record, and it moves to the Archived filter.`))) act.mutate({ id: r.id, action: "delete" });
                      }}
                    >
                      Delete
                    </Button>
                  )}
                </div>
              );
            },
          },
        ]}
      />
      {list.data && <Pager page={page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}
      {!editable && <p className="mt-4 text-xs text-muted">Collections are edited through the API in this version of the portal. Publishing and unpublishing work here.</p>}
    </div>
  );
}
