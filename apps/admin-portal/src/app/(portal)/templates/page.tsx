"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select, Textarea } from "@/components/ui/kit";
import { useGuardedEdit } from "@/hooks/use-guarded-edit";
import { useSession } from "@/hooks/use-session";
import { useValidatedSearch } from "@/hooks/use-validated-search";
import { blockedLocale, blockedTemplateKey, dltError, localeError, messageError, sampleJsonError, subjectError, TEMPLATE_CHANNELS, type TemplateErrors, templateFormErrors, templateKeyError } from "@/lib/admin-form-validation";
import { api, errorText } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

interface Template {
  id: string;
  key: string;
  channel: "EMAIL" | "SMS" | "PUSH" | "WHATSAPP";
  locale: string;
  version: number;
  subject: string | null;
  body: string;
  dltTemplateId: string | null;
  active: boolean;
  createdAt: string;
}

export default function TemplatesPage() {
  const qc = useQueryClient();
  const { can } = useSession();
  const editor = can("ADMIN", "CONTENT_EDITOR");
  const search = useValidatedSearch("templateKey");
  const key = search.applied;
  const list = useQuery({ queryKey: ["templates", key], queryFn: () => api<Template[]>("admin/notifications/templates", { query: { key: key || undefined } }) });
  const [draft, setDraft] = useState({ key: "", channel: "EMAIL", locale: "en", subject: "", body: "", dlt: "" });
  const [sample, setSample] = useState('{ "ref": "AF-26-ABC123", "totalPaise": 2310000 }');
  const [errors, setErrors] = useState<TemplateErrors>({});
  const [sampleError, setSampleError] = useState<string>();
  const guarded = useGuardedEdit();
  /** Re-checks a field as it changes, but only once it is already showing an error, so typing is never nagged. */
  const live = (field: keyof TemplateErrors, check: (value: string) => string | undefined, value: string) => setErrors((current) => ({ ...current, [field]: current[field] ? check(value) : undefined }));
  const refresh = () => qc.invalidateQueries({ queryKey: ["templates"] });

  const create = useMutation({
    mutationFn: () => api("admin/notifications/templates", { method: "POST", body: { key: draft.key.trim(), channel: draft.channel, locale: draft.locale || undefined, subject: draft.subject || undefined, body: draft.body, dltTemplateId: draft.dlt || undefined } }),
    onSuccess: refresh,
  });
  const activate = useMutation({ mutationFn: (id: string) => api(`admin/notifications/templates/${id}/activate`, { method: "POST" }), onSuccess: refresh });
  const preview = useMutation({
    mutationFn: () => {
      let data: unknown = {};
      try {
        data = JSON.parse(sample);
      } catch {
        throw new Error("The sample data is not valid JSON.");
      }
      return api<{ text: string; html?: string; variables: string[] }>("admin/notifications/templates/preview", { method: "POST", body: { body: draft.body, subject: draft.subject || undefined, channel: draft.channel, data } });
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Message templates" actions={editor && (<a className="admin-create-action" href="#create-record">New template version</a>)}>
        <Input aria-label="Filter by key" placeholder="Filter by key, e.g. booking.confirmed" {...search.inputProps} className="w-72" />
        {search.error && <p className="w-full text-xs text-danger" role="alert">{search.error}</p>}
      </PageHeader>
      <p className="-mt-3 text-sm text-muted">Every edit makes a new version. Only the active version is sent, so you can draft and preview safely, then activate.</p>
      <DataTable
        rows={list.data}
        loading={list.isLoading}
        error={list.error}
        rowKey={(t) => t.id}
        empty="No templates"
        columns={[
          { header: "Key", cell: (t) => <span className="font-mono text-xs">{t.key}</span> },
          { header: "Channel", cell: (t) => t.channel },
          { header: "Version", cell: (t) => `v${t.version} (${t.locale})` },
          { header: "Body", cell: (t) => <span className="line-clamp-2 max-w-md text-muted">{t.body}</span> },
          { header: "Created", cell: (t) => dateTime(t.createdAt) },
          { header: "State", cell: (t) => <Badge tone={t.active ? "success" : "neutral"}>{t.active ? "Active" : "Draft"}</Badge> },
          {
            header: "",
            cell: (t) => (
              <span className="flex gap-1">
                {editor && !t.active && (
                  <Button variant="secondary" loading={activate.isPending && activate.variables === t.id} onClick={async () => (await confirmDialog(`Make v${t.version} the live ${t.channel} message for ${t.key}?`)) && activate.mutate(t.id)}>
                    Activate
                  </Button>
                )}
                {editor && (
                  <Button variant="ghost" onClick={() => {
                    setDraft({ key: t.key, channel: t.channel, locale: t.locale, subject: t.subject ?? "", body: t.body, dlt: t.dltTemplateId ?? "" });
                    setErrors({});
                  }}>
                    Edit as new
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
      {activate.error && <Alert>{errorText(activate.error)}</Alert>}

      {editor && (
        <Card className="space-y-3 p-5">
          <h2 id="create-record" className="font-semibold">New version</h2>
          <form
            className="grid gap-3 sm:grid-cols-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (create.isPending) return;
              const found = templateFormErrors(draft);
              setErrors(found);
              if (Object.values(found).some(Boolean)) return;
              create.mutate();
            }}
          >
            <Field label="Key" hint="e.g. booking.confirmed" error={errors.key}>
              <Input
                required
                maxLength={100}
                value={draft.key}
                aria-invalid={!!errors.key}
                onChange={(e) => {
                  const next = guarded(e, draft.key, blockedTemplateKey);
                  setDraft((d) => ({ ...d, key: next.value }));
                  setErrors((current) => ({ ...current, key: next.error }));
                }}
                onBlur={() => {
                  const trimmed = draft.key.trim();
                  setDraft((d) => ({ ...d, key: trimmed }));
                  setErrors((current) => ({ ...current, key: templateKeyError(trimmed) }));
                }}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Channel" error={errors.channel}>
                <Select
                  value={draft.channel}
                  onChange={(e) => {
                    setDraft((d) => ({ ...d, channel: e.target.value }));
                    setErrors((current) => ({ ...current, channel: undefined, subject: undefined, dlt: undefined }));
                  }}
                >
                  {TEMPLATE_CHANNELS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Language" error={errors.locale}>
                <Input
                  value={draft.locale}
                  maxLength={10}
                  aria-invalid={!!errors.locale}
                  onChange={(e) => {
                    const next = guarded(e, draft.locale, blockedLocale);
                    setDraft((d) => ({ ...d, locale: next.value }));
                    setErrors((current) => ({ ...current, locale: next.error }));
                  }}
                  onBlur={() => setErrors((current) => ({ ...current, locale: localeError(draft.locale) }))}
                />
              </Field>
            </div>
            {draft.channel === "EMAIL" && (
              <div className="sm:col-span-2">
                <Field label="Subject" error={errors.subject}>
                  <Input
                    required
                    value={draft.subject}
                    maxLength={200}
                    aria-invalid={!!errors.subject}
                    onChange={(e) => {
                      setDraft((d) => ({ ...d, subject: e.target.value }));
                      live("subject", (v) => subjectError(v, draft.channel), e.target.value);
                    }}
                    onBlur={() => setErrors((current) => ({ ...current, subject: subjectError(draft.subject, draft.channel) }))}
                  />
                </Field>
              </div>
            )}
            <div className="sm:col-span-2">
              <Field label="Message" hint="Use {{name}} style placeholders. Preview below shows them filled in." error={errors.body}>
                <Textarea
                  required
                  value={draft.body}
                  maxLength={5000}
                  aria-invalid={!!errors.body}
                  className="min-h-32"
                  onChange={(e) => {
                    setDraft((d) => ({ ...d, body: e.target.value }));
                    live("body", messageError, e.target.value);
                  }}
                  onBlur={() => setErrors((current) => ({ ...current, body: messageError(draft.body) }))}
                />
              </Field>
            </div>
            {draft.channel === "SMS" && (
              <Field label="DLT template id" hint="Required for SMS in India. Must match the registered template." error={errors.dlt}>
                <Input
                  value={draft.dlt}
                  aria-invalid={!!errors.dlt}
                  onChange={(e) => {
                    setDraft((d) => ({ ...d, dlt: e.target.value }));
                    live("dlt", (v) => dltError(v, draft.channel), e.target.value);
                  }}
                  onBlur={() => setErrors((current) => ({ ...current, dlt: dltError(draft.dlt, draft.channel) }))}
                />
              </Field>
            )}
            <div className="sm:col-span-2">
              <Field label="Sample data for the preview (JSON)" error={sampleError}>
                <Textarea
                  value={sample}
                  aria-invalid={!!sampleError}
                  className="min-h-16 font-mono text-xs"
                  onChange={(e) => {
                    setSample(e.target.value);
                    if (sampleError) setSampleError(sampleJsonError(e.target.value));
                  }}
                  onBlur={() => setSampleError(sampleJsonError(sample))}
                />
              </Field>
            </div>
            <div className="space-y-3 sm:col-span-2">
              {preview.data && (
                <Card className="space-y-1 bg-surface-2 p-3 text-sm">
                  {draft.channel === "EMAIL" && draft.subject && <p className="font-semibold">{draft.subject}</p>}
                  <p className="whitespace-pre-line">{preview.data.text}</p>
                  {preview.data.variables.length > 0 && <p className="text-xs text-muted">Placeholders used: {preview.data.variables.join(", ")}</p>}
                </Card>
              )}
              {(create.error || preview.error) && <Alert>{preview.error instanceof Error && !create.error ? preview.error.message : errorText(create.error ?? preview.error)}</Alert>}
              {create.isSuccess && <Alert tone="success">Saved as a new version. Activate it from the list when you are happy.</Alert>}
              <div className="flex gap-3">
                <Button type="button" variant="secondary" loading={preview.isPending} disabled={!draft.body} onClick={() => {
                    const bad = sampleJsonError(sample);
                    setSampleError(bad);
                    if (!bad) preview.mutate();
                  }}>
                  Preview
                </Button>
                <Button type="submit" loading={create.isPending}>
                  Save new version
                </Button>
              </div>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
