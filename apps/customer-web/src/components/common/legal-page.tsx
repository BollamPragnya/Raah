import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { SITE } from "@/lib/site";

/** A paragraph, or a bulleted list when given an array of strings. Write a link as [text](/path). */
export type LegalBlock = string | string[];
export interface LegalSection {
  id: string;
  heading: string;
  body: LegalBlock[];
}

/** Turns [text](/path) into a link and leaves the rest as plain text. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\[[^\]]+\]\([^)]+\))/g).map((part, i) => {
        const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
        return m ? (
          <Link key={i} href={m[2]!} className="font-semibold text-primary-ink hover:underline">
            {m[1]}
          </Link>
        ) : (
          part
        );
      })}
    </>
  );
}

function Blocks({ body }: { body: LegalBlock[] }) {
  return (
    <>
      {body.map((b, i) =>
        Array.isArray(b) ? (
          <ul key={i} className="list-disc space-y-1.5 pl-6">
            {b.map((item) => (
              <li key={item}>
                <Rich text={item} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>
            <Rich text={b} />
          </p>
        ),
      )}
    </>
  );
}

/** Shared layout for the policy pages: banner, a contents list and numbered sections. */
export function LegalPage({ eyebrow, title, subtitle, updated, sections }: { eyebrow: string; title: string; subtitle: string; updated: string; sections: LegalSection[] }) {
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow={eyebrow} title={title} subtitle={subtitle} />
      <p className="mb-6 text-sm text-muted">Last updated: {updated}</p>
      <nav aria-label="On this page" className="mb-10 rounded-2xl border border-border bg-surface p-5">
        <p className="mb-3 text-sm font-bold">On this page</p>
        <ol className="grid gap-x-8 text-sm sm:grid-cols-2">
          {sections.map((s, i) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="inline-flex min-h-[24px] items-center text-primary-ink hover:underline">
                {i + 1}. {s.heading}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <div className="space-y-10">
        {sections.map((s, i) => (
          <section key={s.id} id={s.id} className="scroll-mt-28 space-y-3 leading-7 text-foreground/85">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              {i + 1}. {s.heading}
            </h2>
            <Blocks body={s.body} />
          </section>
        ))}
      </div>
      <aside className="mt-12 rounded-2xl bg-primary-soft p-6 text-sm leading-6">
        <p className="font-bold">Questions about this page?</p>
        <p className="mt-1">
          Call <a className="font-semibold text-primary-ink hover:underline" href={SITE.phoneHref}>{SITE.phone}</a>, email{" "}
          <a className="font-semibold text-primary-ink hover:underline" href={`mailto:${SITE.email}`}>{SITE.email}</a> or{" "}
          <Link className="font-semibold text-primary-ink hover:underline" href="/callback">request a callback</Link>.
        </p>
      </aside>
    </div>
  );
}
