import type { PlannerState, PresetId, Task, WbsNode } from "./types";
import { SCHEMA_VERSION } from "./types";

export function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export const PRESETS: { id: PresetId; label: string; description: string }[] = [
  {
    id: "general-30",
    label: "General Project — 30 tasks",
    description: "Thirty generic tasks from planning to completion, 1 h each.",
  },
  {
    id: "garage-16",
    label: "DIY Garage Rental — 16 parts",
    description: "Sixteen construction and business work packages (125 h) with a seeded structure.",
  },
];

const GENERAL_TITLES = [
  "Project Planning", "Budget", "Research", "Design", "Development", "Testing", "Content",
  "Marketing", "Client Communication", "Meetings", "Documentation", "Analysis", "Strategy",
  "Prototyping", "Implementation", "Review", "Revisions", "Quality Control", "Launch Preparation",
  "Launch", "Training", "Support", "Reporting", "Optimization", "Administration", "Scheduling",
  "Coordination", "Final Review", "Delivery", "Project Completion",
];

// Project content (Finnish titles are user content, not UI labels). Sum = 125 h.
const GARAGE_TASKS: [string, number][] = [
  ["1. Johdanto ja tavoitteet", 5],
  ["2. Toimintaidea ja asiakastarpeet", 7],
  ["3. Sijainti ja tontin valinta", 8],
  ["4. Rakennuksen suunnittelu", 15],
  ["5. Rakentamisen toteutus", 12],
  ["6. Talotekniikka", 8],
  ["7. Työkalut ja koneet", 10],
  ["8. Turvallisuus ja ympäristö", 7],
  ["9. Luvat, vastuut ja vakuutukset", 5],
  ["10. Aikataulu ja resurssit", 5],
  ["11. Rakennus- ja investointibudjetti", 12],
  ["12. Käyttökustannukset ja kannattavuus", 10],
  ["13. Riskianalyysi ja laadunvarmistus", 4],
  ["14. Portfolio ja dokumentointi", 10],
  ["15. Yhteenveto ja loppuraportti", 5],
  ["16. Liitteet ja lähdeluettelo", 2],
];

/** The old plan referred to 135 h; the 16 estimates actually sum to 125 h. */
export const GARAGE_REFERENCE_HOURS = 135;
export const GARAGE_STARTER_HOURS = 125;

const GARAGE_WBS: [string, string[]][] = [
  ["1. Project Management", ["Project scope and goals", "Schedule and milestones", "Risk analysis"]],
  ["2. Business Concept", ["Target customers and demand", "Rental model and services", "Number of work bays"]],
  ["3. Site and Building Design", ["Site selection", "Floor plan and building design", "Permits and requirements"]],
  ["4. Construction Planning", ["Groundworks and foundations", "Frame, walls and roof", "Interior finishes and external works"]],
  ["5. Equipment and Technical Systems", ["Electricity, heating and ventilation", "Lifts, tools and machinery", "Water, drainage and waste systems"]],
  ["6. Budget and Business Feasibility", ["Construction and equipment costs", "Operating costs and pricing", "Revenue and break-even analysis"]],
  ["7. Safety and Compliance", ["Worker and customer safety", "Fire and environmental safety", "Legal responsibilities and insurance"]],
  ["8. Operations and Final Documentation", ["Booking and access procedures", "Maintenance and customer instructions", "Portfolio, final report and presentation"]],
];

export function newTask(title = "", est = 1): Task {
  return {
    id: uid("task"),
    title,
    est,
    actual: 0,
    progress: 0,
    status: "Not Started",
    priority: "Medium",
    start: "",
    due: "",
    dep: "",
    notes: "",
  };
}

export function newNode(partial: Partial<WbsNode> & Pick<WbsNode, "kind">): WbsNode {
  return {
    id: uid("node"),
    title: "",
    notes: "",
    notesOpen: false,
    image: "",
    shape: "rounded",
    color: "default",
    x: 40,
    y: 220,
    ...partial,
  };
}

export const BOX_W = 200;
export const COL_GAP = 40;

function generalWbs(tasks: Task[]): WbsNode[] {
  const cols = 6;
  return tasks.map((t, i) =>
    newNode({
      kind: "task",
      taskId: t.id,
      x: 40 + (i % cols) * (BOX_W + COL_GAP),
      y: 220 + Math.floor(i / cols) * 130,
    })
  );
}

function garageWbs(): WbsNode[] {
  const out: WbsNode[] = [];
  const colors = ["coral", "lemon", "sky", "mint", "lavender", "peach", "rose", "sage"];
  GARAGE_WBS.forEach(([title, sides], i) => {
    const main = newNode({ kind: "category", title, x: 40 + i * (BOX_W + COL_GAP), y: 220, color: colors[i] });
    out.push(main);
    sides.forEach((s, j) =>
      out.push(newNode({ kind: "side", parentId: main.id, title: s, x: 60 + i * (BOX_W + COL_GAP), y: 350 + j * 100, color: colors[i] }))
    );
  });
  return out;
}

export function makePreset(preset: PresetId): PlannerState {
  const today = new Date().toISOString().slice(0, 10);
  const general = preset === "general-30";
  const tasks = general
    ? GENERAL_TITLES.map((t) => newTask(t, 1))
    : GARAGE_TASKS.map(([t, h]) => newTask(t, h));
  const nodes = general ? generalWbs(tasks) : garageWbs();
  const width = Math.max(1600, Math.max(...nodes.map((n) => n.x)) + BOX_W + 200);
  const welcome = uid("report");
  return {
    schema: SCHEMA_VERSION,
    preset,
    settings: {
      name: general ? "New Project" : "DIY Garage Rental Project",
      start: today,
      deadline: "",
      rate: 60,
      budget: 0,
      workday: 8,
      excludeWeekends: true,
    },
    tasks,
    wbs: {
      root: {
        visible: true,
        title: general ? "Project" : "0. DIY Garage Rental Project",
        x: Math.round(width / 2 - 140),
        y: 50,
        shape: "rounded",
        color: "slate",
      },
      nodes,
      links: [],
      width,
      height: 900,
      zoom: 1,
    },
    risks: [],
    costItems: [],
    reports: [
      {
        id: welcome,
        title: "Introduction",
        content: "<h1>Introduction</h1><p>Start writing your first chapter here.</p>",
        updatedAt: Date.now(),
      },
    ],
    activeReportId: welcome,
    resources: { sources: [], materials: [], media: [] },
    ganttZoom: 1,
  };
}
