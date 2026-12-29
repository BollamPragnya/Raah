"use client";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui/kit";
import { fileToBase64 } from "@/lib/api";

export interface DialogField {
  name: string;
  label: string;
  type?: "text" | "email" | "tel" | "number" | "textarea" | "select" | "file";
  /** For type "file": accepted types, e.g. "application/pdf". The value submitted is `<file name>::<base64 content>`. */
  accept?: string;
  /** For type "select". */
  options?: Array<{ value: string; label: string }>;
  /** A heading shown above this field, to group a long form. */
  section?: string;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  minLength?: number;
  maxLength?: number;
  autoComplete?: string;
  /** Pre-filled value (editing). */
  initial?: string;
}

interface Props {
  open: boolean;
  title: string;
  description?: string;
  fields: DialogField[];
  submitLabel: string;
  /** "danger" for actions that cut access or refuse money. */
  tone?: "primary" | "danger";
  loading?: boolean;
  /** An error from the request, shown inside the dialog so the person can fix it without losing what they typed. */
  error?: string;
  onSubmit: (values: Record<string, string>) => void;
  onClose: () => void;
}

/**
 * A modal form: labelled fields, built-in validation, an inline error and a busy state. Replaces the browser's
 * prompt() boxes. Uses the native <dialog> element, so focus is trapped, Escape closes it, and the page behind
 * stays inert. The form state lives in an inner component that exists only while the dialog is open, so it
 * always starts empty.
 */
export function FormDialog(props: Props) {
  return props.open ? <Inner {...props} /> : null;
}

function Inner({ title, description, fields, submitLabel, tone = "primary", loading, error, onSubmit, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.name, f.initial ?? (f.type === "select" ? (f.options?.[0]?.value ?? "") : "")])));

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    // jsdom (tests) has no showModal; a real browser always does.
    if (typeof d.showModal === "function" && !d.open) d.showModal();
    else d.setAttribute("open", "");
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()])));
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="form-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!loading) onClose();
      }}
      onClick={(e) => {
        // A click on the dimmed backdrop (the dialog element itself) closes it; clicks inside the form do not.
        if (e.target === ref.current && !loading) onClose();
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface p-0 text-foreground shadow-lift backdrop:bg-foreground/40"
    >
      <form onSubmit={submit} className="space-y-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="form-dialog-title" className="text-lg font-bold">{title}</h2>
            {description && <p className="mt-1 text-sm text-muted">{description}</p>}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} disabled={loading} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 disabled:opacity-50">
            <X className="size-5" aria-hidden />
          </button>
        </div>

        {fields.map((f, i) => {
          const common = { name: f.name, required: f.required ?? true, placeholder: f.placeholder, minLength: f.minLength, maxLength: f.maxLength, autoFocus: i === 0, value: values[f.name] ?? "", onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [f.name]: e.target.value })) };
          return (
            <div key={f.name} className="space-y-4">
              {f.section && <p className="border-t border-border pt-4 text-xs font-bold uppercase tracking-wider text-muted first:border-0 first:pt-0">{f.section}</p>}
              <Field label={f.label} hint={f.hint} required={f.required ?? true}>
                {f.type === "file" ? <FileInput name={f.name} accept={f.accept} required={f.required ?? true} onChange={(v) => setValues((x) => ({ ...x, [f.name]: v }))} /> : f.type === "textarea" ? <Textarea {...common} rows={3} /> : f.type === "select" ? <Select {...common}>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select> : <Input {...common} type={f.type ?? "text"} autoComplete={f.autoComplete} />}
              </Field>
            </div>
          );
        })}

        {error && <Alert>{error}</Alert>}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button type="submit" variant={tone === "danger" ? "danger" : "primary"} loading={loading}>{submitLabel}</Button>
        </div>
      </form>
    </dialog>
  );
}

/** A file picker whose chosen file is read into the form as `<name>::<base64>`. */
function FileInput({ name, accept, required, onChange }: { name: string; accept?: string; required: boolean; onChange: (v: string) => void }) {
  return (
    <input
      type="file"
      name={name}
      accept={accept}
      required={required}
      className="block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary-soft file:px-3 file:py-1 file:text-sm file:font-medium"
      onChange={async (e) => {
        const f = e.target.files?.[0];
        onChange(f ? `${f.name}::${await fileToBase64(f)}` : "");
      }}
    />
  );
}

/** Splits a "file" field value back into its name and base64 content. */
export function splitFile(v: string | undefined): { fileName: string; contentBase64: string } | undefined {
  const i = v?.indexOf("::") ?? -1;
  return v && i > 0 ? { fileName: v.slice(0, i), contentBase64: v.slice(i + 2) } : undefined;
}
