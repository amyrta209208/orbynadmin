"use client";

import * as React from "react";
import { IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePlanner, useConfirm } from "@/lib/planner/store";
import type { Risk } from "@/lib/planner/types";
import { riskLevel } from "@/lib/planner/calc";
import { uid } from "@/lib/planner/presets";
import { Empty, Field, Panel, Pill, inputCls, rangeCls } from "./shared";

export const LEVEL_STYLE = {
  Low: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  Moderate: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  High: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  Critical: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
} as const;

const IMPACT = ["", "Low", "Minor", "Moderate", "Major", "Severe"];
const PROB = ["", "Unlikely", "Possible", "Likely", "Probable", "Very likely"];
const blank = (): Omit<Risk, "id"> => ({ description: "", impact: 1, probability: 1, actionPlan: "", responsible: "" });

export function RiskRegister({ risks }: { risks: Risk[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Risk</th>
            <th className="px-2 py-2 text-center font-medium">Impact</th>
            <th className="px-2 py-2 text-center font-medium">Probability</th>
            <th className="px-2 py-2 text-center font-medium">Index</th>
            <th className="px-2 py-2 font-medium">Level</th>
            <th className="px-2 py-2 font-medium">Action plan</th>
            <th className="px-2 py-2 font-medium">Responsible</th>
          </tr>
        </thead>
        <tbody>
          {risks.map((r) => {
            const s = r.impact * r.probability;
            const lv = riskLevel(s);
            return (
              <tr key={r.id} className="border-b align-top last:border-0">
                <td className="py-2.5 pr-3 font-medium">{r.description}</td>
                <td className="px-2 py-2.5 text-center tabular-nums">{r.impact}</td>
                <td className="px-2 py-2.5 text-center tabular-nums">{r.probability}</td>
                <td className="px-2 py-2.5 text-center font-semibold tabular-nums">{s}</td>
                <td className="px-2 py-2.5"><Pill className={LEVEL_STYLE[lv]}>{lv}</Pill></td>
                <td className="px-2 py-2.5 whitespace-pre-wrap text-muted-foreground">{r.actionPlan || "—"}</td>
                <td className="px-2 py-2.5 text-muted-foreground">{r.responsible || "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function RiskPanel() {
  const { state, update } = usePlanner();
  const confirm = useConfirm();
  const [form, setForm] = React.useState(blank());
  const [editing, setEditing] = React.useState<string | null>(null);
  const score = form.impact * form.probability;
  const level = riskLevel(score);

  const save = () => {
    if (!form.description.trim()) return;
    if (editing) update((s) => ({ ...s, risks: s.risks.map((r) => (r.id === editing ? { ...r, ...form } : r)) }));
    else update((s) => ({ ...s, risks: [{ id: uid("risk"), ...form }, ...s.risks] }));
    setForm(blank());
    setEditing(null);
  };

  return (
    <Panel title="Risk Analysis" description="Risk index = impact × probability (1–25)">
      <div className="grid gap-6 p-4 md:p-5 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <form
          className="space-y-4 rounded-xl border bg-muted/30 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h3 className="text-sm font-semibold">{editing ? "Edit risk" : "New risk"}</h3>
          <Field label="Risk — what could happen">
            <textarea className={cn(inputCls, "h-auto py-2")} rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
          </Field>
          <Field label={`Impact: ${form.impact} · ${IMPACT[form.impact]}`}>
            <input type="range" min={1} max={5} className={rangeCls} value={form.impact} onChange={(e) => setForm({ ...form, impact: +e.target.value })} />
          </Field>
          <Field label={`Probability: ${form.probability} · ${PROB[form.probability]}`}>
            <input type="range" min={1} max={5} className={rangeCls} value={form.probability} onChange={(e) => setForm({ ...form, probability: +e.target.value })} />
          </Field>
          <div className="flex items-center justify-between rounded-lg bg-background px-3 py-2">
            <span className="text-sm text-muted-foreground">Risk index</span>
            <span className="flex items-center gap-2">
              <b className="text-lg tabular-nums">{score}</b>
              <Pill className={LEVEL_STYLE[level]}>{level}</Pill>
            </span>
          </div>
          <Field label="Action plan">
            <textarea className={cn(inputCls, "h-auto py-2")} rows={2} value={form.actionPlan} onChange={(e) => setForm({ ...form, actionPlan: e.target.value })} />
          </Field>
          <Field label="Responsible person(s)">
            <input className={inputCls} value={form.responsible} onChange={(e) => setForm({ ...form, responsible: e.target.value })} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={!form.description.trim()}>
              {editing ? "Save changes" : (<><IconPlus /> Add risk</>)}
            </Button>
            {editing && (
              <Button type="button" variant="ghost" onClick={() => (setEditing(null), setForm(blank()))}>
                Cancel
              </Button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">Low 1–4 · Moderate 5–9 · High 10–16 · Critical 17–25</p>
        </form>

        <div className="min-w-0">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Risk Register</h3>
            <span className="text-xs text-muted-foreground">{state.risks.length} risk{state.risks.length === 1 ? "" : "s"}</span>
          </div>
          {state.risks.length === 0 ? (
            <Empty title="No risks registered yet">Describe what could go wrong, rate it, and plan a response.</Empty>
          ) : (
            <ul className="space-y-2">
              {[...state.risks]
                .sort((a, b) => b.impact * b.probability - a.impact * a.probability)
                .map((r) => {
                  const s = r.impact * r.probability;
                  const lv = riskLevel(s);
                  return (
                    <li key={r.id} className={cn("rounded-xl border p-3.5", editing === r.id && "ring-2 ring-primary/40")}>
                      <div className="flex items-start gap-3">
                        <div className={cn("flex size-10 shrink-0 flex-col items-center justify-center rounded-lg text-sm font-semibold tabular-nums", LEVEL_STYLE[lv])}>{s}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-medium">{r.description}</p>
                            <Pill className={LEVEL_STYLE[lv]}>{lv}</Pill>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Impact {r.impact} × Probability {r.probability}
                            {r.responsible && ` · Responsible: ${r.responsible}`}
                          </p>
                          {r.actionPlan && <p className="mt-1.5 text-sm whitespace-pre-wrap">{r.actionPlan}</p>}
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <Button size="icon-sm" variant="ghost" aria-label="Edit risk" onClick={() => (setEditing(r.id), setForm({ description: r.description, impact: r.impact, probability: r.probability, actionPlan: r.actionPlan, responsible: r.responsible }))}>
                            <IconPencil />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            className="text-destructive"
                            aria-label="Delete risk"
                            onClick={async () => {
                              if (await confirm({ title: "Delete this risk?", description: r.description, confirmLabel: "Delete", destructive: true })) {
                                update((st) => ({ ...st, risks: st.risks.filter((x) => x.id !== r.id) }));
                                if (editing === r.id) {
                                  setEditing(null);
                                  setForm(blank());
                                }
                              }
                            }}
                          >
                            <IconTrash />
                          </Button>
                        </div>
                      </div>
                    </li>
                  );
                })}
            </ul>
          )}
        </div>
      </div>
    </Panel>
  );
}
