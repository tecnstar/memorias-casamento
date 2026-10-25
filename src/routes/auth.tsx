import { createFileRoute } from "@tanstack/react-router";
import { AuthPage } from "@/components/auth-page";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Entrar — Memórias" },
      { name: "description", content: "Entre para gerenciar suas galerias de fotos." },
      { property: "og:title", content: "Entrar — Memórias" },
      { property: "og:description", content: "Entre para gerenciar suas galerias de fotos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});
