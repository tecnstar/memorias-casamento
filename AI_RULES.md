# AI_RULES.md

## Tech Stack

- **React 19** — UI library. Use functional components with hooks. Always use TypeScript.
- **TypeScript** — All source files must be typed. Strict mode is on.
- **TanStack Router** — File-based routing. Routes live in `src/routes/`. Keep route definitions in `src/App.tsx` (or the router config) and never add routes elsewhere.
- **TanStack Query** — Server-state management. Wrap queries/mutations with `useQuery`/`useMutation` from `@tanstack/react-query`. Do not use `useState` for fetched data.
- **Tailwind CSS v4** — All styling must use Tailwind utility classes. Do not write custom CSS or CSS modules.
- **shadcn/ui** — Prebuilt UI components in `src/components/ui/`. Import them via `@/components/ui/<name>`. Never edit these files directly; create new components if you need customization.
- **Radix UI** — shadcn/ui is built on Radix primitives. Use Radix directly only when shadcn lacks a component.
- **Supabase** — Backend-as-a-Service. Use the client in `src/integrations/supabase/` for auth and database. Never instantiate `createClient` outside the integration folder.
- **Vite** — Build tool and dev server. Do not change build config unless required.
- **Vitest + Testing Library** — Tests live in `src/test/`. Use `@testing-library/react` and `@testing-library/jest-dom`.

## Library Usage Rules

- **Routing**: Use `@tanstack/react-router` for all navigation. Links come from the router, not plain `<a>` tags. Route paths are defined in `src/routes/`.
- **Styling**: Use Tailwind CSS exclusively. Never use inline styles, CSS modules, or custom style tags. Use `tailwind-merge` for conditional classes and `class-variance-authority` for variant-based components.
- **UI Components**: Prefer shadcn/ui components from `src/components/ui/`. Use `lucide-react` for icons. Use `sonner` for toast notifications.
- **Forms**: Use `react-hook-form` with `@hookform/resolvers` (Zod schema validation). Zod is the only schema/validation library allowed.
- **State**: Use `@tanstack/react-query` for server state and `useState`/`useReducer` only for local, transient UI state. Do not use Redux, Zustand, or other global stores.
- **Data Fetching**: All API calls go through Supabase client or TanStack Query. Do not use `fetch` directly unless calling an external third-party endpoint.
- **Authentication**: All auth flows use Supabase Auth via the integration in `src/integrations/supabase/`. Use the shared helpers there; do not reimplement auth logic.
- **Dates**: Use `date-fns` for date manipulation. `react-day-picker` is for calendar UI components only.
- **Charts**: Use `recharts` for any data visualization.
- **Carousel**: Use `embla-carousel-react` for carousels.
- **Server Functions**: Use TanStack Start's server functions (`src/server.ts`, `src/start.ts`) for backend logic. Do not write separate API routes.