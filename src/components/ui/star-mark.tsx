import { cn } from "@/lib/utils";

/** Four-point star emblem inspired by the Old Library swatch motif */
export function StarMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={cn("h-4 w-4", className)}
    >
      <path d="M12 1.5c.3 5.2 1.8 8.3 4.1 9.5 1.7.9 3.9 1 6.4 1-2.5 0-4.7.1-6.4 1-2.3 1.2-3.8 4.3-4.1 9.5-.3-5.2-1.8-8.3-4.1-9.5-1.7-.9-3.9-1-6.4-1 2.5 0 4.7-.1 6.4-1 2.3-1.2 3.8-4.3 4.1-9.5Z" />
    </svg>
  );
}
