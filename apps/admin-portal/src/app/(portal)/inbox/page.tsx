"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Search, Send, MessageSquare, ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, Button, Empty, Input, Skeleton } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { useStaff } from "@/hooks/use-staff";
import { useValidatedSearch } from "@/hooks/use-validated-search";
import { api, ApiError, errorText } from "@/lib/api";
import { statusLabel } from "@/lib/format";
import type { LeadDetail } from "@/types/staff";
import "./inbox.css";

interface Conversation { id: string; channel: "WHATSAPP" | "CHAT"; contactPhone: string | null; contactName: string | null; topic: string | null; leadId: string | null; bookingId: string | null; assigneeId: string | null; status: string; lastMessageAt: string; messages: Array<{ body: string; direction: string }> }
const TOPICS: Record<string, string> = { PACKAGE: "Holiday packages", FLIGHT: "Flights", HOTEL: "Hotels", CRUISE: "Cruises", EXPERIENCE: "Experiences", OTHER: "Something else" };
interface Message { id: string; direction: string; from: string; body: string; status: string; at: string }
function useContact(conv: Conversation) { return useQuery({ queryKey: ["lead", conv.leadId], queryFn: () => api<LeadDetail>(`ops/leads/${conv.leadId}`), enabled: !!conv.leadId }); }
function Avatar({ name }: { name: string }) { return <span className={`inbox-avatar inbox-avatar-${name.charCodeAt(0) % 4}`}>{name.split(/\s+/).slice(0,2).map(s => s[0]).join("").toUpperCase()}</span>; }
function ConversationItem({ conv, active, onSelect }: { conv: Conversation; active: boolean; onSelect: () => void }) {
  const lead = useContact(conv);
  const name = conv.contactName ?? lead.data?.name ?? conv.contactPhone ?? "Chat customer";
  return <button className={`inbox-conversation ${active ? "is-selected" : ""}`} aria-pressed={active} onClick={onSelect}><Avatar name={name} /><span className="inbox-conversation-copy"><span className="inbox-conversation-title"><strong>{name}</strong><time dateTime={conv.lastMessageAt}>{new Date(conv.lastMessageAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</time></span><span className="inbox-preview">{conv.messages[0]?.body ?? "No messages yet"}</span><span className="inbox-channel">{conv.channel === "WHATSAPP" ? "WhatsApp" : "Chat"}{conv.topic ? ` · ${TOPICS[conv.topic] ?? conv.topic}` : ""}</span></span></button>;
}
function Thread({ conv, onChanged }: { conv: Conversation; onChanged: () => void }) {
  const qc = useQueryClient();
  const staff = useStaff();
  const { user } = useSession();
  const contact = useContact(conv);
  const name = conv.contactName ?? contact.data?.name ?? conv.contactPhone ?? "Chat customer";
  const msgs = useQuery({ queryKey: ["inbox-messages", conv.id], queryFn: () => api<Message[]>(`ops/inbox/conversations/${conv.id}/messages`), refetchInterval: 5000 });
  const [text, setText] = useState("");
  const [tpl, setTpl] = useState({ name: "", params: "" });
  const end = useRef<HTMLDivElement>(null);
  const count = msgs.data?.length ?? 0;
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [count]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["inbox-messages", conv.id] }); onChanged(); };
  const reply = useMutation({ mutationFn: () => api(`ops/inbox/conversations/${conv.id}/messages`, { method: "POST", body: { body: text.trim() } }), onSuccess: () => { setText(""); refresh(); } });
  const outsideWindow = reply.error instanceof ApiError && /24 hours/.test(reply.error.problem.detail ?? "");
  const template = useMutation({ mutationFn: () => api(`ops/inbox/conversations/${conv.id}/template`, { method: "POST", body: { template: tpl.name.trim(), params: tpl.params.split(",").map(p => p.trim()).filter(Boolean) } }), onSuccess: () => { setTpl({ name: "", params: "" }); reply.reset(); refresh(); } });
  const claim = useMutation({ mutationFn: () => api(`ops/inbox/conversations/${conv.id}/assignee`, { method: "PUT", body: { assigneeId: user!.id } }), onSuccess: onChanged });
  const close = useMutation({ mutationFn: () => api(`ops/inbox/conversations/${conv.id}/close`, { method: "POST" }), onSuccess: onChanged });
  return <section className="inbox-thread" aria-label="Selected conversation">
    <header className="inbox-thread-header"><div className="inbox-thread-contact"><Avatar name={name} /><div><h2>{name}</h2><p>{contact.data?.email ?? conv.contactPhone ?? statusLabel(conv.channel)}</p></div></div><span className={`inbox-status ${conv.status === "OPEN" ? "is-open" : ""}`}>{statusLabel(conv.status)}</span></header>
    <div className="inbox-assignment"><span>{staff.nameOf(conv.assigneeId)}</span><div><button disabled={!user || claim.isPending} onClick={() => claim.mutate()}>Assign to me</button>{conv.status === "OPEN" && <button disabled={close.isPending} onClick={() => close.mutate()}>Close conversation</button>}</div></div>
    <div className="inbox-messages" aria-live="polite">{msgs.isLoading && <Skeleton className="h-24" />}{msgs.error && <Alert>{errorText(msgs.error)}</Alert>}{msgs.data?.length === 0 && <Empty title="No messages yet" />}{msgs.data?.map((m, index, all) => <div key={m.id}>{(index === 0 || new Date(m.at).toDateString() !== new Date(all[index-1].at).toDateString()) && <div className="inbox-day"><span>{new Date(m.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span></div>}<div className={`inbox-message-wrap ${m.direction === "IN" ? "is-incoming" : "is-outgoing"}`}><div className="inbox-message">{m.body}</div><p>{new Date(m.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}{m.direction !== "IN" ? ` · ${statusLabel(m.status)}` : ""}</p></div></div>)}<div ref={end} /></div>
    {(reply.error || claim.error || close.error) && <Alert tone={outsideWindow ? "warning" : "danger"}>{errorText(reply.error ?? claim.error ?? close.error)}</Alert>}
    {outsideWindow && conv.channel === "WHATSAPP" && <form className="inbox-template" onSubmit={e => { e.preventDefault(); template.mutate(); }}><label>Approved template name<Input required value={tpl.name} onChange={e => setTpl({ ...tpl, name: e.target.value })} /></label><label>Parameters (comma separated)<Input value={tpl.params} onChange={e => setTpl({ ...tpl, params: e.target.value })} /></label><Button loading={template.isPending} type="submit">Send template</Button>{template.error && <Alert>{errorText(template.error)}</Alert>}</form>}
    {conv.status === "OPEN" ? <form className="inbox-composer" onSubmit={e => { e.preventDefault(); if (text.trim()) reply.mutate(); }}><label htmlFor="inbox-reply">Reply</label><textarea id="inbox-reply" value={text} onChange={e => setText(e.target.value)} maxLength={4000} rows={3} placeholder="Type your reply..." /><div><span>Reply via {conv.channel === "WHATSAPP" ? "WhatsApp" : "chat"}</span><Button type="submit" loading={reply.isPending} disabled={!text.trim()}>Send <Send size={16} /></Button></div></form> : <p className="inbox-closed">This conversation is closed.</p>}
  </section>;
}
interface Related { id: string; topic: string | null; status: string; leadId: string | null; lastMessageAt: string }
function CustomerPanel({ conv }: { conv: Conversation }) {
  const lead = useContact(conv);
  const related = useQuery({ queryKey: ["inbox-related", conv.id], queryFn: () => api<Related[]>(`ops/inbox/conversations/${conv.id}/related`), enabled: !!conv.contactPhone });
  const name = conv.contactName ?? lead.data?.name ?? conv.contactPhone ?? "Chat customer";
  return <aside className="inbox-customer"><section className="inbox-profile"><Avatar name={name} /><h2>{name}</h2>{lead.data?.email && <p>{lead.data.email}</p>}<p>{conv.contactPhone ?? lead.data?.phone ?? "No phone linked"}</p><div className="inbox-profile-tags"><span>{statusLabel(conv.channel)}</span>{conv.topic && <span>{TOPICS[conv.topic] ?? conv.topic}</span>}{lead.data && <span>{statusLabel(lead.data.priority)}</span>}</div>{lead.error && <p role="alert">Customer details could not be loaded.</p>}</section><section className="inbox-info"><h2>Linked booking</h2>{conv.bookingId ? <Link className="inbox-booking-link" href="/bookings"><MessageSquare size={24} /><span>Linked booking<small>Browse bookings to view details</small></span><ExternalLink size={14} /></Link> : <p>No booking linked to this conversation.</p>}</section>{related.data && related.data.length > 0 && <section className="inbox-info"><h2>Other chats from this number</h2>{related.data.map(r => <p key={r.id}>{r.topic ? TOPICS[r.topic] ?? r.topic : "Chat"} · {statusLabel(r.status)} · {new Date(r.lastMessageAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}{r.leadId && <> · <Link href={`/leads/${r.leadId}`}>View lead</Link></>}</p>)}</section>}<section className="inbox-info"><div className="inbox-info-heading"><h2>Notes</h2>{conv.leadId && <Link href={`/leads/${conv.leadId}`}>View lead</Link>}</div><p>{lead.data?.notes ?? "No customer notes available."}</p></section>{lead.data && <section className="inbox-info"><h2>Enquiry</h2><p>{lead.data.productTitle ?? lead.data.destinationInterest ?? "General enquiry"}</p><Link href={`/leads/${conv.leadId}`}>Open lead <ExternalLink size={13} /></Link></section>}</aside>;
}
export default function InboxPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState("OPEN");
  const [mine, setMine] = useState(false);
  const search = useValidatedSearch("inbox");
  const [selected, setSelected] = useState<string>();
  const list = useQuery({ queryKey: ["inbox", mine], queryFn: async () => { const groups = await Promise.all(["OPEN", "CLOSED"].map(async state => { const rows: Conversation[] = []; let page = 1; while (true) { const batch = await api<Conversation[]>("ops/inbox/conversations", { query: { status: state, mine: mine || undefined, page } }); rows.push(...batch); if (batch.length < 30) break; page++; } return rows; })); return groups.flat().sort((a,b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()); }, refetchInterval: 8000 });
  const conversations = (list.data ?? []).filter(c => (!status || c.status === status) && `${c.contactName ?? ""} ${c.contactPhone ?? ""} ${c.messages[0]?.body ?? ""}`.toLowerCase().includes(search.applied.toLowerCase()));
  const conv = conversations.find(c => c.id === selected) ?? conversations[0];
  return <div className="inbox-page"><title>Inbox</title><header className="inbox-heading"><div><h1>Inbox</h1><p>Every customer conversation, in one place.</p></div><label className="inbox-mine"><input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} />Assigned to me</label></header><div className="inbox-workspace"><section className="inbox-list-panel" aria-label="Conversations"><div className="inbox-list-controls"><div className="inbox-tabs">{[{ value: "", label: "All" }, { value: "OPEN", label: "Open" }, { value: "CLOSED", label: "Closed" }].map(tab => <button key={tab.value} aria-pressed={status === tab.value} className={status === tab.value ? "is-active" : ""} onClick={() => setStatus(tab.value)}>{tab.label} <span>{list.data ? list.data.filter(c => !tab.value || c.status === tab.value).length : "—"}</span></button>)}</div><label className="inbox-search"><Search size={17} /><input aria-label="Search conversations by name, phone or message" placeholder="Search conversations" {...search.inputProps} /></label>{search.error && <p className="inbox-search-error" role="alert">{search.error}</p>}</div><ul className="inbox-conversations">{list.isLoading && <li><Skeleton className="h-24" /></li>}{list.error && <li><Alert>{errorText(list.error)}</Alert></li>}{!list.isLoading && !list.error && conversations.length === 0 && <li><Empty title="No conversations found" /></li>}{conversations.map(c => <li key={c.id}><ConversationItem conv={c} active={conv?.id === c.id} onSelect={() => setSelected(c.id)} /></li>)}</ul></section>{conv ? <><Thread key={conv.id} conv={conv} onChanged={() => { qc.invalidateQueries({ queryKey: ["inbox"] }); }} /><CustomerPanel key={`customer-${conv.id}`} conv={conv} /></> : <div className="inbox-thread inbox-no-selection"><MessageSquare size={36} /><Empty title="Choose a conversation" /></div>}</div></div>;
}
