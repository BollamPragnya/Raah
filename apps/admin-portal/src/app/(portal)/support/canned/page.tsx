"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Button, Card, Field, Input, Skeleton, Textarea, BackLink } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";

interface Canned {
  id: string;
  title: string;
  body: string;
  shortcut: string | null;
}

const blank = { id: "", title: "", body: "", shortcut: "" };

export default function CannedReplies() {
  const qc = useQueryClient();
  const { can } = useSession();
  const editor = can("ADMIN", "OPS_MANAGER");
  const q = useQuery({ queryKey: ["canned"], queryFn: () => api<Canned[]>("ops/support/canned-replies") });
  const [f, setF] = useState(blank);
  const save = useMutation({
    mutationFn: () => {
      const body = { title: f.title.trim(), body: f.body.trim(), shortcut: f.shortcut.trim() || undefined };
      return f.id ? api(`ops/support/canned-replies/${f.id}`, { method: "PUT", body }) : api("ops/support/canned-replies", { method: "POST", body });
    },
    onSuccess: () => {
      setF(blank);
      qc.invalidateQueries({ queryKey: ["canned"] });
    },
  });

  return (
    <div className="space-y-6">
      <BackLink href="/support">Support queue</BackLink>
      <PageHeader title="Canned replies" actions={editor && (<a className="admin-create-action" href="#create-record">New reply</a>)} />
      {q.isLoading ? (
        <Skeleton className="h-32" />
      ) : q.error ? (
        <Alert>{errorText(q.error)}</Alert>
      ) : (
        <ul className="space-y-3">
          {q.data!.length === 0 && <li className="text-sm text-muted">No canned replies yet.</li>}
          {q.data!.map((c) => (
            <li key={c.id}>
              <Card className="flex items-start justify-between gap-3 p-4">
                <div className="text-sm">
                  <p className="font-semibold">
                    {c.title} {c.shortcut && <span className="font-mono text-xs text-muted">/{c.shortcut}</span>}
                  </p>
                  <p className="whitespace-pre-line text-muted">{c.body}</p>
                </div>
                {editor && (
                  <Button variant="ghost" onClick={() => setF({ id: c.id, title: c.title, body: c.body, shortcut: c.shortcut ?? "" })}>
                    Edit
                  </Button>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {editor && (
        <Card className="space-y-3 p-5">
          <h2 id="create-record" className="font-semibold">{f.id ? "Edit reply" : "New reply"}</h2>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Title">
                <Input required maxLength={100} value={f.title} onChange={(e) => setF((s) => ({ ...s, title: e.target.value }))} />
              </Field>
              <Field label="Shortcut (optional)">
                <Input maxLength={30} value={f.shortcut} onChange={(e) => setF((s) => ({ ...s, shortcut: e.target.value }))} />
              </Field>
            </div>
            <Field label="Reply text">
              <Textarea required maxLength={3000} value={f.body} onChange={(e) => setF((s) => ({ ...s, body: e.target.value }))} />
            </Field>
            {save.error && <Alert>{errorText(save.error)}</Alert>}
            <div className="flex gap-3">
              <Button type="submit" loading={save.isPending}>
                {f.id ? "Save changes" : "Add reply"}
              </Button>
              {f.id && (
                <Button type="button" variant="secondary" onClick={() => setF(blank)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
