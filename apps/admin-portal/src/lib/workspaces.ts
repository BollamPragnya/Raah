/** One URL prefix per staff role: admin.anytymfly.com/finance/payments. The prefix is rewritten away by the proxy, so pages stay flat. */
export interface Workspace {
  slug: string;
  role: string;
  label: string;
  /** First screen inside the workspace. */
  home: string;
}

/** Order matters: the first one a user qualifies for is their default workspace. */
export const WORKSPACES: Workspace[] = [
  { slug: "admin", role: "ADMIN", label: "Admin", home: "/dashboard" },
  { slug: "opsmanager", role: "OPS_MANAGER", label: "Ops manager", home: "/dashboard" },
  { slug: "finance", role: "FINANCE", label: "Finance", home: "/dashboard" },
  { slug: "consultant", role: "CONSULTANT", label: "Consultant", home: "/leads" },
  { slug: "supportagent", role: "SUPPORT_AGENT", label: "Support agent", home: "/support" },
  { slug: "content", role: "CONTENT_EDITOR", label: "Content editor", home: "/catalogue/packages" },
];

export const WORKSPACE_COOKIE = "afs_ws";

export const workspaceBySlug = (slug: string | undefined) => WORKSPACES.find((w) => w.slug === slug);

/** Splits "/finance/payments" into { workspace: finance, rest: "/payments" }; unprefixed paths come back with no workspace. */
export function splitWorkspace(path: string): { workspace: Workspace | undefined; rest: string } {
  const slug = path.split("/")[1];
  const workspace = workspaceBySlug(slug);
  if (!workspace) return { workspace: undefined, rest: path };
  return { workspace, rest: path.slice(slug.length + 1) || "/" };
}

/** Workspaces a user may enter. SUPER_ADMIN passes every role check, as in the API. */
export const workspacesFor = (roles: string[]) => WORKSPACES.filter((w) => roles.includes("SUPER_ADMIN") || roles.includes(w.role));
