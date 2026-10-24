import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { deleteGallery, getMyGallery, updateGallery } from "@/lib/gallery.functions";
import { extFor, validateImage } from "@/lib/gallery-rules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { shareUrl, usePreview } from "./dashboard";

export const Route = createFileRoute("/_authenticated/galleries/$id")({
  head: () => ({ meta: [
    { title: "Editar galeria — Memórias" },
    { name: "description", content: "Edite a capa e o compartilhamento da sua galeria." },
    { property: "og:title", content: "Editar galeria — Memórias" },
    { property: "og:description", content: "Edite a capa e o compartilhamento da sua galeria." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: EditGallery,
});

function EditGallery() {
  const { id } = Route.useParams();
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const get = useServerFn(getMyGallery);
  const save = useServerFn(updateGallery);
  const del = useServerFn(deleteGallery);
  const preview = usePreview();
  const q = useQuery({ queryKey: ["my-gallery", id], queryFn: () => get({ data: { id } }) });

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [published, setPublished] = useState(false);
  const [cover, setCover] = useState<string | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [pwMode, setPwMode] = useState<"keep" | "set" | "remove">("keep");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    setTitle(q.data.title ?? "");
    setDescription(q.data.description ?? "");
    setPublished(!!q.data.is_published);
    setCover(q.data.background_image_path ?? null);
    setCoverPreview(q.data.coverUrl);
  }, [q.data]);

  async function onCover(file?: File) {
    if (!file) return;
    const err = validateImage(file);
    if (err) {
      toast.error(err);
      return;
    }
    setBusy(true);
    const path = `covers/${user.id}/${crypto.randomUUID()}.${extFor(file.type)}`;
    const { error } = await supabase.storage.from("media").upload(path, file, { contentType: file.type });
    setBusy(false);
    if (error) {
      toast.error("Falha ao enviar a capa. Tente novamente.");
      return;
    }
    setCover(path);
    setCoverPreview(URL.createObjectURL(file));
  }

  async function onSave() {
    setBusy(true);
    try {
      await save({
        data: {
          id, title, description, isPublished: published, backgroundImagePath: cover,
          ...(pwMode === "keep" ? {} : { password: pwMode === "remove" ? "" : password }),
        },
      });
      const old = q.data?.background_image_path;
      if (old && old !== cover) await supabase.storage.from("media").remove([old]);
      setPwMode("keep");
      setPassword("");
      await qc.invalidateQueries();
      toast.success("Salvo");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (q.isLoading) return <p className="p-8 text-muted-foreground">Carregando…</p>;
  if (q.error || !q.data) return <p className="p-8 text-destructive">Galeria não encontrada.</p>;

  return (
    <main className="mx-auto max-w-xl space-y-6 px-5 py-8">
      <Link to="/dashboard" className="text-sm text-muted-foreground hover:underline">← Todas as galerias</Link>
      <h1 className="text-4xl">Editar galeria</h1>

      <div className="space-y-2">
        <Label>Imagem de capa</Label>
        <div className="relative aspect-[3/2] overflow-hidden rounded-xl border bg-muted">
          {coverPreview && <img src={coverPreview} alt="" className="h-full w-full object-cover" />}
        </div>
        <Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => onCover(e.target.files?.[0])} disabled={busy} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="t">Título</Label>
        <Input id="t" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="d">Descrição</Label>
        <Textarea id="d" value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} />
      </div>

      <div className="space-y-2 rounded-xl border p-4">
        <p className="font-medium">Senha {q.data.has_password ? "(ativada)" : "(desativada)"}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={pwMode === "keep" ? "default" : "outline"} onClick={() => setPwMode("keep")}>Manter</Button>
          <Button size="sm" variant={pwMode === "set" ? "default" : "outline"} onClick={() => setPwMode("set")}>Definir nova</Button>
          {q.data.has_password && (
            <Button size="sm" variant={pwMode === "remove" ? "default" : "outline"} onClick={() => setPwMode("remove")}>Remover</Button>
          )}
        </div>
        {pwMode === "set" && (
          <Input type="password" placeholder="Pelo menos 4 caracteres" value={password} onChange={(e) => setPassword(e.target.value)} />
        )}
      </div>

      <label className="flex items-center justify-between rounded-xl border p-4">
        <span className="font-medium">Publicada</span>
        <Switch checked={published} onCheckedChange={setPublished} />
      </label>

      <div className="flex flex-wrap gap-2">
        <Button onClick={onSave} disabled={busy || !title.trim()}>{busy ? "Salvando…" : "Salvar"}</Button>
        <Button variant="outline" onClick={() => preview(id)}>Abrir galeria</Button>
        <Button
          variant="outline"
          onClick={async () => {
            if (!q.data?.slug) return;
            await navigator.clipboard.writeText(shareUrl(q.data.slug));
            toast.success("Link copiado");
          }}
        >
          Copiar link
        </Button>
      </div>

      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive" className="w-full">Excluir galeria</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir esta galeria?</AlertDialogTitle>
            <AlertDialogDescription>Todas as fotos, comentários e curtidas serão removidos permanentemente.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                try {
                  await del({ data: { id } });
                  qc.invalidateQueries({ queryKey: ["my-galleries"] });
                  navigate({ to: "/dashboard" });
                  toast.success("Galeria excluída");
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
