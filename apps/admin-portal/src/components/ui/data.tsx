"use client";
import { Archive, Ban, BadgeCheck, Check, ChevronLeft, ChevronRight, Download, Eye, EyeOff, Home, type LucideIcon, Pause, Pencil, Play, Power, ReceiptIndianRupee, Send, Trash2, Undo2, Upload, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType, ReactElement, ReactNode } from "react";
import { Children, cloneElement, isValidElement, useContext } from "react";
import { AdminSectionContext } from "@/components/shell/admin-section-context";
import { Alert, Button, Empty, Skeleton, cx } from "@/components/ui/kit";
import { errorText } from "@/lib/api";

export function PageHeader({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children?: ReactNode }) {
  const section = useContext(AdminSectionContext);
  const home = (usePathname() ?? "").startsWith("/business") ? "/business" : "/";
  const group = section ?? (["Inbox", "Bookings", "Waitlist", "Leads", "Support", "Visa", "Reviews", "Fraud review", "Partner accounts", "Confirmation contacts", "Channel manager", "Corporate accounts", "Suppliers"].includes(title) ? "Operations" : ["Payments", "Coupons and offers", "Pricing rules", "Add-ons", "Wallet", "Finance settings", "Partner payouts", "Loyalty", "Reports"].includes(title) ? "Finance" : ["Staff", "Consultant shifts", "Audit log", "Flags and tests", "Analytics events", "AI prompts", "Security (2FA)"].includes(title) ? "Settings" : "Content");
  const descriptions: Record<string, string> = {
    Inbox: "Manage conversations and keep every customer connected.",
    Waitlist: "Track waiting customers, seat availability and departure offers.",
    Leads: "Manage enquiries and turn travel plans into bookings.",
    Support: "Review requests and help travellers at every step.",
    Payments: "Track transactions, payment status and refunds.",
    "Coupons and offers": "Create and manage promotions for your customers.",
    "Pricing rules": "Manage pricing policies and service charges.",
    Staff: "Manage your team, access and account security.",
    Packages: "Organize holiday packages and manage published content.",
    Experiences: "Manage experiences and activities in your catalogue.",
    Cruises: "Manage cruise packages and their published details.",
    Stays: "Manage hotels, room types and property content.",
    Destinations: "Organize the places your customers can explore.",
    Blog: "Manage travel stories and editorial content.",
    Pages: "Manage website pages and published content.",
    "Audit log": "Review changes and activity across the workspace.",
  };
  const description = subtitle ?? descriptions[title];
  const toolbarItems = Children.toArray(children);
  return (
    <div className="admin-page-header">
      <title>{title}</title>
      <nav className="admin-section-breadcrumb" aria-label="Page breadcrumb"><Link href={home} aria-label="Home"><Home size={16} /></Link><span>/</span><span>{group}</span><span>/</span><strong>{title}</strong></nav>
      <div className="admin-page-heading-row"><div className="admin-page-title">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="admin-page-primary-actions">{actions}</div>}</div>
      {toolbarItems.length > 0 && <div className="admin-page-actions flex flex-wrap items-center gap-3 [&_select]:w-auto [&_select]:min-w-44">{toolbarItems}</div>}
    </div>
  );
}

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Keep the written labels on this column's action buttons instead of turning them into icons. */
  keepLabels?: boolean;
}

/** Row-action words that read better as an icon (the word stays as the tooltip and the accessible name). */
const ACTION_ICONS: Array<[RegExp, LucideIcon]> = [
  [/^(edit|update|change)$/i, Pencil], [/^(delete|remove)$/i, Trash2], [/^hide$/i, EyeOff], [/^(offer|view|open)$/i, Eye],
  [/^(approve|accept|verify)$/i, Check], [/^(reject|decline|transfer failed)$/i, X], [/^(withdraw|refund|cancel)$/i, Undo2], [/^download$/i, Download],
  [/^(retire|archive)$/i, Archive], [/^publish$/i, Upload], [/^switch off$/i, Power], [/^assign$/i, UserPlus], [/^(collect|mark paid|record payment|pay)$/i, ReceiptIndianRupee],
  [/^(activate|reactivate)$/i, Play], [/^suspend$/i, Pause], [/^terminate$/i, Ban], [/^(send|resend|mark sending)$/i, Send], [/^verified?$/i, BadgeCheck],
];

/** Turns known action buttons inside an actions cell into compact icon buttons. Anything else is left exactly as written. */
function iconify(node: ReactNode): ReactNode {
  return Children.map(node, (child) => {
    if (!isValidElement(child)) return child;
    const el = child as ReactElement<{ children?: ReactNode; className?: string; title?: string }>;
    if (el.type === Button) {
      const parts = Children.toArray(el.props.children);
      const word = parts.length === 1 && typeof parts[0] === "string" ? (parts[0] as string).trim() : undefined;
      const Icon = word ? ACTION_ICONS.find(([re]) => re.test(word))?.[1] : undefined;
      if (word && Icon) return cloneElement(el, { title: word, "aria-label": word, className: cx(el.props.className, "!px-2.5 !py-2"), children: <Icon className="size-4" aria-hidden /> } as never);
      return child;
    }
    return el.props.children !== undefined ? cloneElement(el, { children: iconify(el.props.children) } as never) : child;
  });
}

const isActions = (h: string) => h === "" || /actions$/i.test(h);

/** Table with loading, error and empty states; rows may be clickable. */
export function DataTable<T>({ columns, rows, loading, error, empty = "Nothing here yet", onRow, rowKey }: { columns: Column<T>[]; rows: T[] | undefined; loading?: boolean; error?: unknown; empty?: string; onRow?: (row: T) => void; rowKey: (row: T) => string }) {
  if (loading)
    return (
      <div className="admin-table-loading space-y-2 rounded-2xl border border-border bg-surface p-4 shadow-card">
        <Skeleton className="h-8" />
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    );
  if (error) return <Alert>{errorText(error)}</Alert>;
  if (!rows || rows.length === 0) return <Empty title={empty} />;
  return (
    <div className="admin-data-table overflow-x-auto rounded-2xl border border-border bg-surface shadow-card">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border bg-surface-2/70 text-[11px] uppercase tracking-wider text-muted">
          <tr>
            {columns.map((c) => (
              <th key={c.header} scope="col" className={cx("whitespace-nowrap px-4 py-3 font-bold", c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              className={cx("transition-colors", onRow && "cursor-pointer hover:bg-primary-soft/60 focus-visible:bg-primary-soft/60 focus-visible:outline-offset-[-2px]")}
              onClick={onRow ? () => onRow(r) : undefined}
              onKeyDown={onRow ? (e) => e.key === "Enter" && onRow(r) : undefined}
              tabIndex={onRow ? 0 : undefined}
            >
              {columns.map((c) => (
                <td key={c.header} className={cx("px-4 py-3.5 align-middle", c.className)}>
                  {isActions(c.header) && !c.keepLabels ? iconify(c.cell(r)) : c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="admin-pagination mt-4 flex items-center justify-between text-sm">
      <span className="text-muted">
        Showing {total ? (page - 1) * pageSize + 1 : 0}&ndash;{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="size-4" aria-hidden /> Previous
        </Button>
        <span className="admin-page-number" aria-current="page">{page}</span>
        <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

const STAT_TONES = { primary: "bg-primary-soft text-primary", success: "bg-success-soft text-success", warning: "bg-warning-soft text-warning", danger: "bg-danger-soft text-danger", accent: "bg-accent-soft text-accent" } as const;

/** A headline figure. Pass an icon and tone to make a row of them scannable. */
export function Stat({ label, value, hint, icon: Icon, tone = "primary" }: { label: string; value: ReactNode; hint?: string; icon?: ComponentType<{ className?: string }>; tone?: keyof typeof STAT_TONES }) {
  return (
    <div className="admin-stat flex items-start justify-between gap-3 rounded-2xl border border-border bg-surface p-5 shadow-card">
      <div className="min-w-0">
        <p className="text-sm font-medium text-muted">{label}</p>
        <p className="mt-1.5 text-3xl font-extrabold tracking-tight">{value}</p>
        {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
      </div>
      {Icon && (
        <span className={cx("flex size-11 shrink-0 items-center justify-center rounded-2xl", STAT_TONES[tone])} aria-hidden>
          <Icon className="size-5" />
        </span>
      )}
    </div>
  );
}

export function KeyValue({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
      <dl className="admin-key-values grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 border-b border-border/70 py-2">
          <dt className="text-muted">{k}</dt>
          <dd className="text-right font-semibold">{v ?? "-"}</dd>
        </div>
      ))}
    </dl>
  );
}
