"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { confirmDialog } from "@/components/ui/confirm";
import { KeyValue } from "@/components/ui/data";
import { toast } from "@/components/ui/toast";
import { Badge, Button, Card } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { dateTime } from "@/lib/format";

interface Account { holderName: string; bankName: string; ifsc: string; accountNumber: string; verified: boolean; createdAt: string }

/** The business's payout account, as staff see it, with the step that makes it payable. */
export function BankAccountPanel({ tenantId }: { tenantId: string }) {
  const qc = useQueryClient();
  const { can } = useSession();
  const q = useQuery({ queryKey: ["tenant-bank-admin", tenantId], queryFn: () => api<{ current: Account | null; history: Account[] }>(`admin/tenants/${tenantId}/bank-account`) });
  const verify = useMutation({ mutationFn: () => api(`admin/tenants/${tenantId}/bank-account/verify`, { method: "POST" }), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["tenant-bank-admin", tenantId] }); toast.success("Bank account verified."); }, onError: (e) => toast.error(errorText(e)) });
  const a = q.data?.current;
  return (
    <Card className="space-y-3 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-bold">Payout bank account</h2>
        {a && !a.verified && can("ADMIN", "FINANCE") && <Button loading={verify.isPending} onClick={async () => (await confirmDialog({ title: "Verify this bank account?", message: `Confirm ${a.holderName} (${a.bankName} ${a.accountNumber}) really belongs to this business, for example with a small test transfer. Payouts go to it from now on.`, confirmLabel: "Verify" })) && verify.mutate()}>Verify</Button>}
      </div>
      {a ? <KeyValue rows={[["Account holder", a.holderName], ["Bank", `${a.bankName} · ${a.ifsc}`], ["Account number", a.accountNumber], ["Added", dateTime(a.createdAt)], ["Status", <Badge key="s" tone={a.verified ? "success" : "warning"}>{a.verified ? "Verified" : "Not verified"}</Badge>]]} /> : <p className="text-sm text-muted">No bank account yet. The business adds it in its portal under Wallet &amp; earnings.</p>}
      {q.data && q.data.history.length > 1 && <p className="text-xs text-muted">{q.data.history.length - 1} earlier account(s) retired; payouts already requested still go to the account they were requested for.</p>}
    </Card>
  );
}
