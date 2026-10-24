import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { createGallery, listMyGalleries, ownerEnterGallery } from "@/lib/gallery.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [
    { title: "Suas galerias — Memórias" },
    { name: "description", content: "Gerencie suas galerias privadas do Memórias." },
    { property: "og:title", content: "Suas galerias — Memórias" },
    { property: "og:description", content: "Gerencie suas galerias privadas do Memórias." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: Dashboard,
});

export function shareUrl(slug: string) {
  return `${window.location.origin}/g/${slug}`;
}

export function usePreview() {
  const enter = useServerFn(ownerEnterGallery);
  return async (id: string) => {
    try {
      const { slug, token } = await enter({ data: { id } });
      sessionStorage.setItem(`g:${slug}`, token);
      window.open(`/g/${slug}`, "_blank");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
}

function Dashboard() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const list = useServerFn(listMyGalleries);
  const create = useServerFn(createGallery);
  const preview = usePreview();
  const [title, setTitle] = useState("");
  const q = useQuery({ queryKey: ["my-galleries"], queryFn: () => list() });
  const m = useMutation({
    mutationFn: () => create({ data: { title } }),
    onSuccess: (g) => {
      qc.invalidateQueries({ queryKey: ["my-galleries"] });
      navigate({ to: "/galleries/$id", params: { id: g.id } });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <main className="mx-auto max-w-2xl px-5 py-8">
      <header className="mb-8 flex items-center justify-between">
        <h1 className="text-4xl">Suas galerias</h1>
        <Button variant="ghost" onClick={signOut}>Sair</Button>
      </header>
      <form
        className="mb-8 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) m.mutate();
        }}
      >
        <Input placeholder="Título da nova galeria" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className="h-11" />
        <Button type="submit" className="h-11" disabled={m.isPending || !title.trim()}>Criar</Button>
      </form>
      {q.isLoading && <p className="text-muted-foreground">Carregando…</p>}
      {q.error && <p className="text-destructive">Não foi possível carregar as galerias. {(q.error as Error).message}</p>}
      {q.data?.length === 0 && <p className="text-muted-foreground">Nenhuma galeria ainda — crie a primeira acima.</p>}
      <ul className="space-y-3">
        {q.data?.map((g) => g.id && g.slug ? (
          <li key={g.id} className="rounded-xl border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <Link to="/galleries/$id" params={{ id: g.id }} className="text-lg font-medium hover:underline">
                {g.title}
              </Link>
              <div className="flex gap-1">
                {g.has_password && <Badge variant="outline">Senha</Badge>}
                <Badge variant={g.is_published ? "default" : "secondary"}>{g.is_published ? "Publicada" : "Rascunho"}</Badge>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" asChild>
                <Link to="/galleries/$id" params={{ id: g.id }}>Editar</Link>
              </Button>
              <Button size="sm" variant="outline" onClick={() => { if (g.id) preview(g.id); }}>Abrir</Button>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  if (!g.slug) return;
                  await navigator.clipboard.writeText(shareUrl(g.slug));
                  toast.success(g.is_published ? "Link copiado" : "Link copiado — publique a galeria para os convidados abrirem");
                }}
              >
                Copiar link
              </Button>
            </div>
          </li>
        ) : null)}
      </ul>
    </main>
  );
}
