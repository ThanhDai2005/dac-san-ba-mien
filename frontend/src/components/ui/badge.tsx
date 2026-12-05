import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const Badge = ({
  className,
  variant = "default",
  ...props
}: HTMLAttributes<HTMLSpanElement> & { variant?: "default" | "outline" }) => (
  <span
    className={cn(
      "inline-flex items-center rounded-md px-2 py-1 text-[11px] font-medium",
      variant === "outline" ? "border" : "bg-slate-100 text-slate-800",
      className,
    )}
    {...props}
  />
);
export { Badge };
