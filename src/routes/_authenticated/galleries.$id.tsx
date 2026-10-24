import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ZoomIn, ZoomOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { deleteGallery, getMyGallery, updateGallery } from "@/lib/gallery.functions";
import { validateImage } from "@/lib/gallery-rules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
  const [pendingCover, setPendingCover] = useState<File | null>(null);
  const [adjustmentPreview, setAdjustmentPreview] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 50, y: 50 });
  const dragPoint = useRef<{ x: number; y: number } | null>(null);
  const adjustmentCanvas = useRef<HTMLCanvasElement>(null);
  const adjustmentImage = useRef<HTMLImageElement | null>(null);
  const pinchDistance = useRef<number | null>(null);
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

  useEffect(() => {
    if (!adjustmentPreview) return;
    const render = () => {
      const image = adjustmentImage.current;
      const canvas = adjustmentCanvas.current;
      const context = canvas?.getContext("2d");
      if (!image || !canvas || !context) return;
      const width = canvas.width;
      const height = canvas.height;
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const drawWidth = image.naturalWidth * scale * zoom;
      const drawHeight = image.naturalHeight * scale * zoom;
      const offsetX = (width - drawWidth) * (offset.x / 100);
      const offsetY = (height - drawHeight) * (offset.y / 100);
      context.clearRect(0, 0, width, height);
      context.save();
      context.translate(width / 2 + offsetX, height / 2 + offsetY);
      context.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
      context.restore();
    };
    if (adjustmentImage.current?.src === adjustmentPreview) {
      render();
    } else {
      const image = new Image();
      image.onload = () => {
        adjustmentImage.current = image;
        render();
      };
      image.src = adjustmentPreview;
    }
  }, [adjustmentPreview, offset, zoom]);

  function onCover(file?: File) {
    if (!file) return;
    const err = validateImage(file);
    if (err) {
      toast.error(err);
      return;
    }
    setPendingCover(file);
    setAdjustmentPreview(URL.createObjectURL(file));
    setZoom(1.1);
    setOffset({ x: 50, y: 50 });
  }

  function cancelCoverAdjustment() {
    if (adjustmentPreview) URL.revokeObjectURL(adjustmentPreview);
    setAdjustmentPreview(null);
    setPendingCover(null);
    setZoom(1);
    setOffset({ x: 50, y: 50 });
  }

  async function confirmCoverAdjustment() {
    if (!pendingCover || !adjustmentImage.current) return;
    setBusy(true);
    try {
      const image = adjustmentImage.current;
      const aspect = 8 / 3;
      const cropWidth = Math.min(image.naturalWidth, image.naturalHeight * aspect);
      const width = Math.max(1, Math.floor(cropWidth / zoom));
      const height = Math.max(1, Math.floor(width / aspect));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Não foi possível ajustar esta imagem.");
      context.translate(width / 2 + (width - image.naturalWidth) * (offset.x / 100), height / 2 + (height - image.naturalHeight) * (offset.y / 100));
      context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
      const adjusted = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Não foi possível gerar a capa.")), "image/png"));
      const path = `covers/${user.id}/${crypto.randomUUID()}.png`;
      const { error } = await supabase.storage.from("media").upload(path, adjusted, { contentType: "image/png" });
      if (error) throw new Error("Falha ao enviar a capa. Tente novamente.");
      if (coverPreview?.startsWith("blob:")) URL.revokeObjectURL(coverPreview);
      setCover(path);
      setCoverPreview(URL.createObjectURL(adjusted));
      cancelCoverAdjustment();
    } catch (e) {
      toast.error((e as Error).message || "Falha ao ajustar a capa.");
    } finally {
      setBusy(false);
    }
  }

  function moveCover(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragPoint.current || !adjustmentImage.current || !adjustmentCanvas.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const dx = (event.clientX - dragPoint.current.x) * (adjustmentCanvas.current.width / bounds.width);
    const dy = (event.clientY - dragPoint.current.y) * (adjustmentCanvas.current.height / bounds.height);
    dragPoint.current = { x: event.clientX, y: event.clientY };
    const image = adjustmentImage.current;
    const scale = Math.max(adjustmentCanvas.current.width / image.naturalWidth, adjustmentCanvas.current.height / image.naturalHeight) * zoom;
    const overflowX = adjustmentCanvas.current.width - image.naturalWidth * scale;
    const overflowY = adjustmentCanvas.current.height - image.naturalHeight * scale;
    setOffset((current) => ({
      x: Math.abs(overflowX) > 1 ? Math.max(0, Math.min(100, current.x + (dx / overflowX) * 100)) : current.x,
      y: Math.abs(overflowY) > 1 ? Math.max(0, Math.min(100, current.y + (dy / overflowY) * 100)) : current.y,
    }));
  }

  function updatePinch(event: React.TouchEvent<HTMLDivElement>) {
    if (event.touches.length !== 2) return;
    event.preventDefault();
    const a = event.touches[0]!;
    const b = event.touches[1]!;
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (pinchDistance.current !== null) {
      setZoom((current) => Math.max(1, Math.min(4, current * (distance / pinchDistance.current!))));
    }
    pinchDistance.current = distance;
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
        <div className="relative aspect-[8/3] overflow-hidden rounded-xl bg-muted">
          {coverPreview && <img src={coverPreview} alt="Prévia da capa" className="h-full w-full object-cover" />}
        </div>
        <Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { onCover(e.target.files?.[0]); e.target.value = ""; }} disabled={busy} />
        <Dialog open={!!adjustmentPreview} onOpenChange={(open) => !open && cancelCoverAdjustment()}>
          <DialogContent className="max-h-[95vh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>Ajustar imagem de capa</DialogTitle>
              <DialogDescription>Arraste para reposicionar e ajuste o zoom até encontrar o enquadramento ideal.</DialogDescription>
            </DialogHeader>
            {adjustmentPreview && (
              <div className="space-y-5">
                <div
                  className="relative aspect-[8/3] touch-none select-none overflow-hidden rounded-xl bg-[#09090b] ring-2 ring-inset ring-white/80 cursor-grab active:cursor-grabbing"
                  onPointerDown={(event) => { if (event.button !== 0) return; event.preventDefault(); dragPoint.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); }}
                  onPointerMove={moveCover}
                  onPointerUp={() => { dragPoint.current = null; }}
                  onPointerCancel={() => { dragPoint.current = null; }}
                  onTouchStart={(event) => { if (event.touches.length === 2) { dragPoint.current = null; pinchDistance.current = Math.hypot(event.touches[0]!.clientX - event.touches[1]!.clientX, event.touches[0]!.clientY - event.touches[1]!.clientY); } }}
                  onTouchMove={updatePinch}
                  onTouchEnd={() => { pinchDistance.current = null; dragPoint.current = null; }}
                >
                  <canvas ref={adjustmentCanvas} width={1600} height={600} className="absolute inset-0 h-full w-full object-cover" aria-label="Prévia do enquadramento da capa" />
                  <div className="pointer-events-none absolute inset-0 z-10 rounded-xl ring-1 ring-inset ring-white/70" />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-[#09090b]" />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-[#09090b] via-[#09090b]/45 to-transparent" />
                  <h1 className="pointer-events-none absolute inset-x-0 bottom-5 px-6 text-center text-2xl font-medium tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)] sm:bottom-7 sm:text-4xl">{title}</h1>
                </div>
                <p className="text-center text-xs text-muted-foreground">Arraste a imagem dentro da moldura para escolher o enquadramento da capa.</p>
                <div className="grid gap-5 sm:grid-cols-[1fr_auto] sm:items-center">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm"><span>Zoom</span><span className="text-muted-foreground">{zoom.toFixed(1)}×</span></div>
                    <div className="flex items-center gap-3"><ZoomOut className="size-4 text-muted-foreground" /><Slider min={1} max={4} step={0.05} value={[zoom]} onValueChange={(value) => setZoom(value[0] ?? 1)} aria-label="Zoom da capa" /><ZoomIn className="size-4 text-muted-foreground" /></div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="icon" onClick={() => setZoom((value) => Math.max(1, Number((value - 0.1).toFixed(1))))} disabled={zoom <= 1} aria-label="Diminuir zoom"><ZoomOut className="size-4" /></Button>
                    <Button type="button" variant="outline" size="icon" onClick={() => setZoom((value) => Math.min(4, Number((value + 0.1).toFixed(1))))} disabled={zoom >= 4} aria-label="Aumentar zoom"><ZoomIn className="size-4" /></Button>
                    <Button type="button" variant="ghost" onClick={() => { setZoom(1); setOffset({ x: 50, y: 50 }); }}>Redefinir</Button>
                  </div>
                </div>
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button type="button" variant="outline" onClick={cancelCoverAdjustment} disabled={busy}>Cancelar</Button>
                  <Button type="button" onClick={confirmCoverAdjustment} disabled={busy}>{busy ? "Preparando…" : "Confirmar capa"}</Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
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
