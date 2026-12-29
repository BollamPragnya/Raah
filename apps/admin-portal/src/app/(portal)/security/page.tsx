"use client";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Button, Card, Field, Input } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";

export default function SecurityPage() {
  const [code, setCode] = useState("");
  const setup = useMutation({ mutationFn: () => api<{ secret: string; otpauthUri: string }>("auth/staff/2fa/setup", { method: "POST" }) });
  const enable = useMutation({ mutationFn: () => api("auth/staff/2fa/enable", { method: "POST", body: { code } }) });

  return (
    <div className="max-w-xl space-y-6">
      <PageHeader title="Two-factor authentication" />
      <Card className="space-y-4 p-5">
        <p className="text-sm text-muted">Protect your account with a code from an authenticator app (Google Authenticator, Authy, 1Password). Once enabled you will be asked for a code at every sign-in.</p>
        {!setup.data ? (
          <>
            <Alert tone="warning">Setting this up replaces any existing authenticator for your account.</Alert>
            {setup.error && <Alert>{errorText(setup.error)}</Alert>}
            <Button loading={setup.isPending} onClick={() => setup.mutate()}>
              Start setup
            </Button>
          </>
        ) : enable.isSuccess ? (
          <Alert tone="success">Two-factor authentication is on. You will need a code next time you sign in.</Alert>
        ) : (
          <>
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li>
                In your authenticator app choose &ldquo;enter a setup key&rdquo; and type this key: <code className="select-all break-all rounded bg-surface-2 px-1.5 py-0.5 font-mono">{setup.data.secret}</code>
              </li>
              <li>
                Or open this link on a device with the app installed:{" "}
                <a className="break-all text-primary underline" href={setup.data.otpauthUri}>
                  setup link
                </a>
              </li>
              <li>Enter the 6-digit code the app shows to confirm.</li>
            </ol>
            <Field label="6-digit code">
              <Input inputMode="numeric" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="w-40 text-center tracking-[0.4em]" />
            </Field>
            {enable.error && <Alert>{errorText(enable.error)}</Alert>}
            <Button loading={enable.isPending} disabled={code.length !== 6} onClick={() => enable.mutate()}>
              Turn on two-factor
            </Button>
          </>
        )}
      </Card>
    </div>
  );
}
