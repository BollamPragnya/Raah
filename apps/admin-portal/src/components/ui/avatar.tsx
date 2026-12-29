import { cx } from "@/components/ui/kit";

const initials = (name: string) => name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "ST";

/** The person's uploaded photo, or their initials when they have none. */
export function Avatar({ name, src, className }: { name: string; src?: string | null; className?: string }) {
  return (
    <span aria-hidden className={cx("grid shrink-0 place-items-center overflow-hidden rounded-full bg-primary-soft font-bold text-primary-ink", className)}>
      {src ? (
        // Uploads can live on any storage host, so next/image's allow-list does not apply.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        initials(name)
      )}
    </span>
  );
}
