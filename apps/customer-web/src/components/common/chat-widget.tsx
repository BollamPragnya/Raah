"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BedDouble, Compass, HelpCircle, Luggage, MessageCircle, Plane, Plus, Ship, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Button, Input } from "@/components/ui/kit";
import { ApiError, api, errorText } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { SITE } from "@/lib/site";
import { limitPhoneInput, sanitiseNameInput } from "./callback-validation";

interface Message {
  id: string;
  direction: string;
  from: string;
  body: string;
  at: string;
}

interface Chat {
  name: string | null;
  topic: string | null;
  status: string;
  /** A consultant has written in this chat; until then the visitor cannot type. */
  staffJoined: boolean;
  messages: Message[];
}

type Topic = "PACKAGE" | "FLIGHT" | "HOTEL" | "CRUISE" | "EXPERIENCE" | "OTHER";

/** What a visitor can ask about. The key goes to the API, which turns it into the lead's product type. */
const TOPICS: Array<{ key: Topic; label: string; icon: LucideIcon }> = [
  { key: "PACKAGE", label: "Holiday packages", icon: Luggage },
  { key: "FLIGHT", label: "Flights", icon: Plane },
  { key: "HOTEL", label: "Hotels", icon: BedDouble },
  { key: "CRUISE", label: "Cruises", icon: Ship },
  { key: "EXPERIENCE", label: "Experiences", icon: Compass },
  { key: "OTHER", label: "Something else", icon: HelpCircle },
];

const endChat = () => writeToken(null);
const STORE = "anytymfly-chat";
// The visitor's chat key lives in this tab's memory and, where allowed, in localStorage so a refresh resumes the chat.
let memo: string | null | undefined;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
const readToken = (): string | null => {
  if (memo === undefined) {
    try {
      memo = localStorage.getItem(STORE);
    } catch {
      memo = null;
    }
  }
  return memo;
};
const writeToken = (token: string | null) => {
  memo = token;
  try {
    if (token) localStorage.setItem(STORE, token);
    else localStorage.removeItem(STORE);
  } catch {
    // Private mode: the chat still works until the page is closed.
  }
  listeners.forEach((cb) => cb());
};

/**
 * Live chat with the team, open to everyone. A visitor is asked their name, number and what they need, one question at a time; that opens a
 * request for the sales team (a lead) and a conversation in the staff inbox. The HTTP API is the source of truth;
 * the panel polls while open (the realtime socket server can replace polling later).
 */
export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const token = useSyncExternalStore(subscribe, readToken, () => null);
  return (
    <>
      {open && <div role="dialog" aria-label="Chat" className={PANEL}>
        <PanelHeader onClose={() => setOpen(false)} />
        {token ? <ChatPanel token={token} onEnded={endChat} /> : <GuidedIntake onStarted={writeToken} />}
      </div>}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={open ? "Close chat" : "Chat with us"}
        className="fixed bottom-5 right-5 z-30 flex size-14 items-center justify-center rounded-full bg-[#1fa855] text-white shadow-[0_10px_24px_-6px_rgb(31_168_85/0.6)] transition-transform hover:scale-105 max-lg:bottom-24"
      >
        {open ? <X className="size-6" aria-hidden /> : <MessageCircle className="size-7 fill-white/20" aria-hidden />}
      </button>
    </>
  );
}

const PANEL = "fixed bottom-24 right-5 z-30 flex h-[32rem] max-h-[calc(100vh-8rem)] w-[22rem] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-3xl border border-border bg-surface shadow-lift max-lg:bottom-44";

function PanelHeader({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex shrink-0 items-center justify-between bg-gradient-to-r from-primary-hover to-primary px-4 py-3.5 text-white">
      <div>
        <p className="font-bold">Chat with Raah</p>
        <p className="text-xs text-white/80">Live chat with our travel team</p>
      </div>
      <button onClick={onClose} className="text-sm font-medium text-white/85 hover:text-white">
        Minimise
      </button>
    </div>
  );
}

const DRAFT = "anytymfly-chat-draft";
interface Draft {
  name?: string;
  phone?: string;
}
const readDraft = (): Draft => {
  try {
    return JSON.parse(localStorage.getItem(DRAFT) ?? "{}") as Draft;
  } catch {
    return {};
  }
};
const saveDraft = (d: Draft | null) => {
  try {
    if (d) localStorage.setItem(DRAFT, JSON.stringify(d));
    else localStorage.removeItem(DRAFT);
  } catch {
    // Private mode: the flow still works until the tab is closed.
  }
};
// Who this visitor is, kept after a chat starts so their next enquiry only needs a topic.
const WHO = "anytymfly-chat-who";
const readWho = (): Draft | null => {
  try {
    const w = JSON.parse(localStorage.getItem(WHO) ?? "null") as Draft | null;
    return w?.name && w.phone ? w : null;
  } catch {
    return null;
  }
};
const saveWho = (d: Draft | null) => {
  try {
    if (d) localStorage.setItem(WHO, JSON.stringify(d));
    else localStorage.removeItem(WHO);
  } catch {
    // Private mode: they are simply asked again next time.
  }
};
const nameProblem = (v: string): string | null => {
  const t = v.trim();
  if (t.replace(/[^\p{L}]/gu, "").length < 2) return "Please enter your name (at least 2 letters).";
  return /^[\p{L}][\p{L}\p{M} ]*$/u.test(t) ? null : "Use letters and spaces only.";
};
/** The same rules the server applies: Indian mobiles are 10 digits starting 6-9; other countries need +code and 8-15 digits. */
const phoneProblem = (v: string): string | null => {
  const t = v.trim();
  const digits = t.replace(/\D/g, "");
  if (!digits) return "Please enter your mobile number.";
  const indian = (n: string) => /^[6-9]\d{9}$/.test(n);
  const bad = "Enter a valid Indian mobile number: 10 digits starting with 6, 7, 8 or 9.";
  if (t.startsWith("+")) {
    if (digits.startsWith("91")) return indian(digits.slice(2)) ? null : bad;
    return digits.length >= 8 && digits.length <= 15 ? null : "Enter your full number with the country code, e.g. +44 7700 900123.";
  }
  let n = digits;
  if (n.length === 12 && n.startsWith("91")) n = n.slice(2);
  if (n.length === 11 && n.startsWith("0")) n = n.slice(1);
  if (indian(n)) return null;
  if (n.length < 10) return "That number is too short. Indian mobiles have 10 digits.";
  if (n.length > 10) return "That number is too long. Indian mobiles have 10 digits.";
  return bad;
};

function Bubble({ me, children }: { me?: boolean; children: React.ReactNode }) {
  return <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${me ? "ml-auto bg-primary text-primary-fg" : "bg-surface-2"}`}>{children}</div>;
}

/**
 * One question at a time: name, then mobile number, then what they need help with. The answers are asked for in order,
 * so what is on screen is always derived from what has been answered so far (and survives a refresh).
 */
function GuidedIntake({ onStarted }: { onStarted: (token: string) => void }) {
  const [draft, setDraft] = useState<Draft>(() => {
    const d = readDraft();
    return d.name ? d : (readWho() ?? d);
  });
  // Someone we already know: skip straight to the topic.
  const [returning, setReturning] = useState(() => !readDraft().name && !!readWho());
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const update = (d: Draft) => {
    setDraft(d);
    saveDraft(d);
    setValue("");
    setProblem(null);
    setTouched(false);
  };
  const start = useMutation({
    mutationFn: (topic: Topic) => api<{ token: string }>("public/chat", { method: "POST", body: { name: draft.name, phone: draft.phone, topic, consent: true } }),
    onSuccess: (r) => {
      saveDraft(null);
      saveWho({ name: draft.name, phone: draft.phone });
      onStarted(r.token);
    },
    // A number the server rejects is the only likely failure: ask for it again rather than restarting.
    onError: (e) => {
      setProblem(errorText(e));
      if (e instanceof ApiError && e.status === 400) update({ name: draft.name });
    },
  });
  const step = !draft.name ? "name" : !draft.phone ? "phone" : "topic";
  const first = draft.name?.split(/\s+/)[0];
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [step, problem]);

  // Checked as they type; shown once there is something to judge (they left the field, or typed a full-length number).
  const fieldProblem = step === "name" ? nameProblem(value) : step === "phone" ? phoneProblem(value) : null;
  const showProblem = !!value.trim() && !!fieldProblem && (touched || (step === "phone" && value.replace(/\D/g, "").length >= 10));

  const submit = () => {
    setTouched(true);
    if (fieldProblem) return;
    const v = value.trim();
    if (step === "name") update({ name: v.replace(/\s+/g, " ") });
    else if (step === "phone") update({ ...draft, phone: v });
  };

  return (
    <>
      <div className="flex-1 space-y-2 overflow-y-auto p-4 text-sm" aria-live="polite">
        {returning ? (
          <>
            <Bubble>Welcome back, {first}! 👋 What do you need help with?</Bubble>
            <button
              type="button"
              className="text-xs text-muted underline"
              onClick={() => {
                saveWho(null);
                saveDraft(null);
                setDraft({});
                setReturning(false);
              }}
            >
              Not {first}? Use a different name
            </button>
          </>
        ) : (
          <Bubble>Hi! 👋 Welcome to Raah. What&apos;s your name?</Bubble>
        )}
        {!returning && draft.name && (
          <>
            <Bubble me>{draft.name}</Bubble>
            <Bubble>Nice to meet you, {first}! What&apos;s your mobile number? A consultant may call you on it.</Bubble>
          </>
        )}
        {!returning && draft.phone && (
          <>
            <Bubble me>{draft.phone}</Bubble>
            <Bubble>Thanks! What do you need help with?</Bubble>
          </>
        )}
        {step === "topic" && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            {TOPICS.map((t) => (
              <button
                key={t.key}
                type="button"
                disabled={start.isPending}
                onClick={() => {
                  setProblem(null);
                  start.mutate(t.key);
                }}
                className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-left text-xs font-semibold transition hover:border-primary/40 hover:bg-primary-soft disabled:opacity-50"
              >
                <t.icon className="size-4 shrink-0" aria-hidden /> {t.label}
              </button>
            ))}
          </div>
        )}
        {problem && <Alert>{problem}</Alert>}
        <div ref={end} />
      </div>
      {step !== "topic" ? (
        <form
          className="shrink-0 space-y-1.5 border-t border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="flex gap-2">
            <Input
              key={step}
              autoFocus
              aria-label={step === "name" ? "Your name" : "Mobile number"}
              type={step === "phone" ? "tel" : "text"}
              inputMode={step === "phone" ? "tel" : undefined}
              autoComplete={step === "phone" ? "tel" : "name"}
              aria-invalid={showProblem}
              aria-describedby={showProblem ? "chat-field-error" : undefined}
              onBlur={() => setTouched(true)}
              placeholder={step === "name" ? "Type your name" : "98765 43210"}
              value={value}
              onChange={(e) => setValue(step === "phone" ? limitPhoneInput(e.target.value, "IN") : sanitiseNameInput(e.target.value))}
            />
            <Button type="submit" disabled={!value.trim() || !!fieldProblem}>
              Send
            </Button>
          </div>
          {showProblem && (
            <p id="chat-field-error" role="alert" className="text-xs text-danger">
              {fieldProblem}
            </p>
          )}
          {step === "phone" && <p className="text-[11px] text-muted">By sharing your number you agree that Raah may contact you about this request.</p>}
        </form>
      ) : (
        <a href={SITE.whatsappHref} target="_blank" rel="noopener noreferrer" className="shrink-0 border-t border-border p-3 text-center text-xs font-medium text-muted underline">
          Prefer WhatsApp? Message us there
        </a>
      )}
    </>
  );
}

function ChatPanel({ token, onEnded }: { token: string; onEnded: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["guest-chat", token], queryFn: () => api<Chat>(`public/chat/${token}`), refetchInterval: 4000, retry: false });
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const send = useMutation({
    mutationFn: () => api(`public/chat/${token}/messages`, { method: "POST", body: { body: text } }),
    onSuccess: () => {
      setText("");
      qc.invalidateQueries({ queryKey: ["guest-chat", token] });
    },
  });
  const count = q.data?.messages.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count]);
  // A chat the server no longer knows (removed or never saved) goes back to the form.
  const gone = q.error instanceof ApiError && q.error.status === 404;
  useEffect(() => {
    if (gone) onEnded();
  }, [gone, onEnded]);

  const closed = q.data?.status === "CLOSED";
  const locked = !closed && q.data?.staffJoined === false;
  return (
    <>
      <div className="flex-1 space-y-2 overflow-y-auto p-4 text-sm" aria-live="polite">
        {q.isLoading && <p className="text-muted">Connecting...</p>}
        {q.error && !gone && <Alert>{errorText(q.error)}</Alert>}
        {q.data?.messages.map((m) => (
          <div key={m.id} className={`max-w-[85%] rounded-2xl px-3 py-2 ${m.direction === "IN" ? "ml-auto bg-primary text-primary-fg" : "bg-surface-2"}`}>
            <p className="whitespace-pre-line">{m.body}</p>
            <p className="mt-0.5 text-[10px] opacity-70">{dateTime(m.at)}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
      {closed ? (
        <div className="space-y-2 border-t border-border p-3 text-center text-sm">
          <p className="text-muted">This chat has ended.</p>
          <Button type="button" onClick={onEnded}>Start a new chat</Button>
        </div>
      ) : (
        <form
          className="flex shrink-0 gap-2 border-t border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send.mutate();
          }}
        >
          <Input aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} disabled={locked} placeholder={locked ? "Waiting for a consultant to join..." : "Type a message"} />
          <Button type="submit" loading={send.isPending} disabled={locked || !text.trim()}>
            Send
          </Button>
        </form>
      )}
      {locked && <p className="px-4 pb-2 text-center text-[11px] leading-snug text-muted">Our team will connect with you soon. You can reply here once a consultant joins.</p>}
      {!closed && (
        <div className="shrink-0 border-t border-border bg-surface-2/60 px-3 py-2.5">
          <button
            type="button"
            onClick={onEnded}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-surface py-2 text-sm font-semibold text-primary-ink transition hover:border-primary hover:bg-primary-soft"
          >
            <Plus className="size-4" aria-hidden /> Start a new chat
          </button>
        </div>
      )}
      {send.error && <p className="px-3 pb-2 text-xs text-danger">{errorText(send.error)}</p>}
    </>
  );
}
