import type { Metadata } from "next";
import { PlannerApp } from "./planner-app";

export const metadata: Metadata = { title: "Project Planner" };

export default function PlannerPage() {
  return <PlannerApp />;
}
