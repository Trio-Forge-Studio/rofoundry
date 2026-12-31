import { cn } from "@/lib/utils";

/** The mark on its pink tile and the name beside it, which takes the text colour. */
export function Logo({ className, name = true }: { className?: string; name?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span className="grid size-[2.35rem] place-items-center rounded-[0.65rem] bg-pink text-white shadow-[0_3px_0_var(--pink-edge)]">
        <svg className="h-6 w-[1.6rem]" viewBox="0 0 96 92" aria-hidden="true">
          <path
            fill="currentColor"
            d="M0 34H36V24H96V48L77 55C61 61 61 72 75 78L84 82V92H22V82L33 77C45 71 45 60 36 56C19 55 6 46 0 34ZM12 12L19 5L33 21L29 25ZM36 0H48L41 17H36Z"
          />
        </svg>
      </span>
      {name && (
        <svg className="h-[1.3rem] w-auto" viewBox="0 0 420 74" aria-hidden="true">
          <use href="/wordmark.svg#w" />
        </svg>
      )}
    </span>
  );
}
