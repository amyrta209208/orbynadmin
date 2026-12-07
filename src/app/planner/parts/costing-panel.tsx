"use client";

import * as React from "react";
import { toast } from "sonner";
import { IconPhoto, IconPlus, IconTool, IconTrash } from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePlanner, useConfirm } from "@/lib/planner/store";
import type { CostItem, CostKind } from "@/lib/planner/types";
import { fmtEUR, num } from "@/lib/planner/calc";
import { uid } from "@/lib/planner/presets";
import { optimiseImage } from "@/lib/planner/storage";
import { Empty, Field, Panel, inputCls } from "./shared";

export const itemTotal = (c: CostItem) => num(c.amount1) + num(c.amount2) + num(c.amount3);

export function CostingPanel() {
  const { state, update } = usePlanner();
  const confirm = useConfirm();
  const total = state.costItems.reduce((a, c) => a + itemTotal(c), 0);
  const patch = (id: string, p: Partial<CostItem>) => update((s) => ({ ...s, costItems: s.costItems.map((c) => (c.id === id ? { ...c, ...p } : c)) }));
  const add = (kind: CostKind) =>
    update((s) => ({ ...s, costItems: [...s.costItems, { id: uid("cost"), title: "", amount1: "", amount2: "", amount3: "", image: "", description: "", kind }] }));
  const isInstall = (c: CostItem) => c.kind === "install";
  const installTotal = state.costItems.filter(isInstall).reduce((a, c) => a + itemTotal(c), 0);
  const nInstall = state.costItems.filter(isInstall).length;

  const totalEl = (
    <div className="flex items-baseline justify-between rounded-xl bg-muted/50 px-4 py-3">
      <span className="text-sm text-muted-foreground">
        Estimated total · {state.costItems.length} item{state.costItems.length === 1 ? "" : "s"}
      </span>
      <span className="text-right">
        <span className="block text-xl font-semibold tabular-nums">{fmtEUR(total)}</span>
        {nInstall > 0 && (
          <span className="block text-xs text-muted-foreground tabular-nums">
            Equipment {fmtEUR(total - installTotal)} · Installation / work {fmtEUR(installTotal)}
          </span>
        )}
      </span>
    </div>
  );

  return (
    <Panel
      title="Costing Account"
      description="Itemised estimates, separate from the hourly labour cost on the dashboard."
      actions={
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => add("install")}>
            <IconTool /> Add installation / work
          </Button>
          <Button size="sm" onClick={() => add("item")}>
            <IconPlus /> Add item
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-4 md:p-5">
        {totalEl}
        {state.costItems.length === 0 && <Empty title="No cost items yet">Add equipment items, or installation and building work in the hall, with up to three estimates each.</Empty>}
        {state.costItems.map((c, i) => (
          <CostCard
            key={c.id}
            item={c}
            n={i + 1}
            onPatch={(p) => patch(c.id, p)}
            onRemove={async () => {
              if (await confirm({ title: `Remove item ${i + 1}?`, description: c.title || "Untitled item", confirmLabel: "Remove", destructive: true }))
                update((s) => ({ ...s, costItems: s.costItems.filter((x) => x.id !== c.id) }));
            }}
          />
        ))}
        {state.costItems.length > 0 && totalEl}
      </div>
    </Panel>
  );
}

function CostCard({ item: c, n, onPatch, onRemove }: { item: CostItem; n: number; onPatch: (p: Partial<CostItem>) => void; onRemove: () => void }) {
  const file = React.useRef<HTMLInputElement>(null);
  const amt = (k: "amount1" | "amount2" | "amount3", label: string) => (
    <Field label={label}>
      <input inputMode="decimal" className={cn(inputCls, "text-right tabular-nums")} placeholder="0.00" value={c[k]} onChange={(e) => onPatch({ [k]: e.target.value.replace(/[^\d.,-]/g, "") })} />
    </Field>
  );
  return (
    <article className="rounded-xl border">
      <div className="grid gap-4 p-4 md:grid-cols-[132px_minmax(0,1fr)]">
        <button
          onClick={() => file.current?.click()}
          className="group relative flex aspect-square w-full max-w-40 items-center justify-center overflow-hidden rounded-lg border border-dashed bg-muted/40 text-xs text-muted-foreground hover:bg-muted"
          aria-label={c.image ? "Change picture" : "Add picture"}
        >
          {c.image ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.image} alt="" className="size-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 bg-black/50 py-1 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100">Change picture</span>
            </>
          ) : (
            <span className="flex flex-col items-center gap-1"><IconPhoto className="size-5" /> Add picture</span>
          )}
        </button>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              onPatch({ image: await optimiseImage(f, 1200) });
            } catch {
              toast.error("That image could not be loaded.");
            }
          }}
        />
        <div className="min-w-0 space-y-3">
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-muted-foreground tabular-nums">{n}</span>
            <input className={cn(inputCls, "font-medium")} placeholder={c.kind === "install" ? "Installation / work title" : "Item title"} value={c.title} onChange={(e) => onPatch({ title: e.target.value })} aria-label="Item title" />
            <select
              className={cn(inputCls, "w-auto shrink-0")}
              value={c.kind === "install" ? "install" : "item"}
              onChange={(e) => onPatch({ kind: e.target.value as CostKind })}
              aria-label="Cost type"
            >
              <option value="item">Equipment</option>
              <option value="install">Installation / work</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {amt("amount1", "Estimate 1 (€)")}
            {amt("amount2", "Estimate 2 (€)")}
            {amt("amount3", "Estimate 3 (€)")}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Item total</span>
              <span className="flex h-9 items-center justify-end rounded-lg bg-muted/60 px-3 text-sm font-semibold tabular-nums">{fmtEUR(itemTotal(c))}</span>
            </div>
          </div>
          <Field label={c.kind === "install" ? "What the work includes" : "Description of the pictured item"}>
            <textarea className={cn(inputCls, "h-auto py-2")} rows={2} value={c.description} onChange={(e) => onPatch({ description: e.target.value })} />
          </Field>
        </div>
      </div>
      <footer className="flex justify-end border-t border-dashed px-3 py-1.5">
        <Button size="xs" variant="destructive" onClick={onRemove}>
          <IconTrash /> Remove
        </Button>
      </footer>
    </article>
  );
}
