import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Memórias — Galerias de fotos compartilhadas" },
      { name: "description", content: "Crie galerias de fotos privadas que seus convidados podem ver e completar pelo celular." },
      { property: "og:title", content: "Memórias — Galerias de fotos compartilhadas" },
      { property: "og:description", content: "Galerias de fotos privadas onde seus convidados também podem adicionar fotos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-6 text-center">
      <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground">Memórias</p>
      <h1 className="max-w-md text-5xl leading-tight">Todas as fotos do seu dia, em um só lugar.</h1>
      <p className="max-w-sm text-muted-foreground">
        Os convidados abrem seu link, adicionam fotos pelo celular e deixam um recado.
      </p>
      <Button asChild size="lg">
        <Link to="/dashboard">Entrar</Link>
      </Button>
    </main>
  );
}
