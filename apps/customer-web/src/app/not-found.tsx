import { Compass } from "lucide-react";
import { LinkButton } from "@/components/ui/kit";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <span className="mx-auto mb-6 flex size-20 items-center justify-center rounded-full bg-primary-soft text-primary" aria-hidden>
        <Compass className="size-10" />
      </span>
      <p className="text-sm font-bold uppercase tracking-[0.2em] text-accent-ink">Error 404</p>
      <h1 className="mt-2 text-4xl font-extrabold tracking-tight">This page took a different route</h1>
      <p className="mt-3 text-lg leading-8 text-muted">We could not find what you were looking for. Let us point you back to something good.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <LinkButton href="/">Back to home</LinkButton>
        <LinkButton href="/search?type=package" variant="secondary">
          Browse holidays
        </LinkButton>
      </div>
    </div>
  );
}
