# Project Planner

A calm, local-first project planning tool: tasks, timeline, project structure, risks, costing and reporting in one page, with optional cloud saving through Supabase.

## Features

The site opens straight into the planner (`/` redirects to `/planner`). It is a local-first planning tool that needs no account or server:

- **Dashboard:** progress, health (Healthy / Needs Attention / At Risk), task, hour, cost and budget metrics, Project Alerts and a collapsible Project Analysis.
- **Tasks:** at-a-glance cards with status, priority, due state and progress; details for hours, dates, dependencies (cycle-safe, by stable id) and notes; search, filter, sort, drag-and-drop or Move up/down.
- **Timeline:** Gantt chart with dependency arrows, today and deadline markers, weekend handling, proposed dates for unscheduled tasks, zoom and JSON schedule import.
- **Project Structure:** free-form WBS canvas with task-linked boxes, categories, nested side jobs, labelled connections, 7 shapes, 24 colours, notes, images, multi-select, arrange/fit and undo/redo.
- **Risk Analysis**, **Costing Account**, **Reporting** (rich-text chapters with images, audio and video, Word export) and a **Resources** drawer.
- **Data:** autosaves to localStorage with media in IndexedDB. Backups and the shareable HTML include every media file. Older planner backups and shared HTML files can be restored.
- **Cloud saving (optional, Supabase):** sign in with an email link or code to save the project and its media to your Supabase account and open it on any device. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (see `.env.example`) and run the SQL files in `supabase/migrations/` once, in order.
- **Sharing:** click **Share**, invite someone by email and send them the link. They sign in with that email and you both edit the same cloud project (media included). Changes from others appear within a few seconds (Supabase Realtime), and edits made at the same time are merged item by item.
- **Look:** the original planner styling: serif title, six colour themes, an inline settings card and workspace cards.
- **Exports:** Visual PDF (structure, timeline, risks and chapters) and a reporting-only PDF, both through the browser’s Print → Save as PDF.

## Getting started

```bash
git clone https://github.com/amyrta209208/orbynadmin.git
cd orbynadmin
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Requires Node.js 20+.

```bash
npm run build   # production build
npm run start   # run the build
```

## Tech stack

- [Next.js 16](https://nextjs.org) (App Router, Turbopack), React 19, TypeScript
- [Tailwind CSS v4](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com) + [Radix UI](https://www.radix-ui.com)
- [Tabler Icons](https://tabler.io/icons)
- [Supabase](https://supabase.com) for optional cloud saving

## Project structure

```
src/
  app/planner/        # the planner page, styles and panels (parts/)
  lib/planner/        # types, calculations, storage, migration, exports, cloud sync
  components/ui/      # shared UI primitives
supabase/migrations/  # table and storage bucket for cloud saving
```

Built on the open-source [OrbynAdmin](https://github.com/masondevx/orbynadmin) Next.js starter.

## License

[MIT](LICENSE)
