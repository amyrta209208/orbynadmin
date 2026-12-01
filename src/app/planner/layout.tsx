import { TooltipProvider } from "@/components/ui/tooltip";

export default function PlannerLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <TooltipProvider delayDuration={0}>
      <main className="planner-shell min-h-svh px-3 py-5 sm:px-5 md:px-8 md:py-8">{children}</main>
    </TooltipProvider>
  );
}
