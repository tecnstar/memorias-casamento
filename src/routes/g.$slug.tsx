import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Heart, MessageCircle, Camera, ImagePlus, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  addComment,
  confirmUpload,
  createUpload,
  deletePhoto,
  enterGallery,
  getGalleryLanding,
  listComments,
  listPhotos,
  toggleReaction,
} from "@/lib/gallery.functions";
import { validateImage } from "@/lib/gallery-rules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogDescription } from "@/components/ui/dialog";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/g/$slug")({
  head: () => ({
    meta: [
      { title: "Galeria de fotos — Memórias" },
      { name: "description", content: "Veja e compartilhe as fotos deste momento especial." },
      { property: "og:title", content: "Galeria de fotos — Memórias" },
      { property: "og:description", content: "Veja e compartilhe as fotos deste momento especial." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  ssr: false,
  component: GuestGallery,
});

function visitorId() {
  let v = localStorage.getItem("memorias:visitor");
  if (!v) {
    v = crypto.randomUUID().replace(/-/g, "");
    localStorage.setItem("memorias:visitor", v);
  }
  return v;
}

function errMsg(e: unknown) {
  const m = (e as Error)?.message ?? "";
  return m === "ACCESS_DENIED" ? "Sua sessão expirou. Digite a senha novamente." : m || "Algo deu errado.";
}

function GuestGallery() {
  const { slug } = Route.useParams();
  const landing = useServerFn(getGalleryLanding);
  const enter = useServerFn(enterGallery);
  const key = `g:${slug}`;
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(key) ?? localStorage.getItem(key));
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["landing", slug], queryFn: () => landing({ data: { slug } }) });

  function saveToken(t: string | null) {
    if (t) localStorage.setItem(key, t);
    else { localStorage.removeItem(key); sessionStorage.removeItem(key); }
    setToken(t);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { token } = await enter({ data: { slug, password } });
      saveToken(token);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (q.isLoading) return <p className="p-8 text-center text-muted-foreground">Carregando…</p>;
  if (!q.data)
    return (
      <main className="flex min-h-screen items-center justify-center px-6 text-center">
        <div>
          <h1 className="text-3xl">Galeria indisponível</h1>
          <p className="mt-2 text-muted-foreground">Este link não existe ou a galeria ainda não foi publicada.</p>
        </div>
      </main>
    );

  if (token) return <Photos slug={slug} token={token} title={q.data.title} description={q.data.description} coverUrl={q.data.coverUrl} onExpired={() => saveToken(null)} />;

  return (
    <main className="relative flex min-h-screen items-end justify-center overflow-hidden bg-muted px-5 pb-10 sm:items-center">
      {q.data.coverUrl && <img src={q.data.coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />}
      <form onSubmit={submit} className="relative w-full max-w-sm space-y-4 rounded-2xl border bg-card/95 p-6 shadow-lg backdrop-blur">
        <h1 className="text-4xl leading-tight">{q.data.title}</h1>
        {q.data.description && <p className="text-muted-foreground">{q.data.description}</p>}
        {q.data.hasPassword && (
          <Input type="password" placeholder="Senha da galeria" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" aria-label="Senha da galeria" />
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="h-11 w-full" disabled={busy}>{busy ? "Abrindo…" : "Entrar na galeria"}</Button>
      </form>
    </main>
  );
}

type Photo = { id: string; url: string; uploaderName: string; reactions: number; reacted: boolean; comments: number };

function Photos({ slug, token, title, description, coverUrl, onExpired }: { slug: string; token: string; title: string; description: string | null; coverUrl: string | null; onExpired: () => void }) {
  const qc = useQueryClient();
  const list = useServerFn(listPhotos);
  const react = useServerFn(toggleReaction);
  const startUp = useServerFn(createUpload);
  const confirm = useServerFn(confirmUpload);
  const removePhoto = useServerFn(deletePhoto);
  const [vid] = useState(visitorId);
  const [name, setName] = useState(() => localStorage.getItem("memorias:name") ?? "");
  const [uploading, setUploading] = useState<string | null>(null);
  const [open, setOpen] = useState<Photo | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const libRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const qk = ["photos", slug];
  const q = useQuery({ queryKey: qk, queryFn: () => list({ data: { slug, token, visitorId: vid } }), refetchInterval: 20000 });

  // New UI state
  const [showUploadMenu, setShowUploadMenu] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<FileList | null>(null);
  const [showNameModal, setShowNameModal] = useState(false);
  const [currentSlide, setCurrentSlide] = useState(0);

  useEffect(() => { supabase.auth.getSession().then(({ data }) => setIsOwner(!!data.session)); }, []);
  useEffect(() => { if ((q.error as Error)?.message === "ACCESS_DENIED") onExpired(); }, [q.error, onExpired]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const who = name.trim();
    if (!who) { toast.error("Digite seu nome antes de enviar fotos."); return; }
    localStorage.setItem("memorias:name", who);
    const arr = [...files];
    let ok = 0;
    for (let i = 0; i < arr.length; i++) {
      const f = arr[i]!;
      setUploading(`Enviando ${i + 1} de ${arr.length}…`);
      const err = validateImage(f);
      if (err) { toast.error(`${f.name}: ${err}`); continue; }
      try {
        const { path, uploadToken } = await startUp({ data: { slug, token, contentType: f.type, size: f.size } });
        const { error } = await supabase.storage.from("media").uploadToSignedUrl(path, uploadToken, f, { contentType: f.type });
        if (error) throw new Error("Falha no envio. Tente novamente.");
        await confirm({ data: { slug, token, path, uploaderName: who } });
        ok++;
      } catch (e) {
        toast.error(errMsg(e));
      }
    }
    setUploading(null);
    if (libRef.current) libRef.current.value = "";
    if (camRef.current) camRef.current.value = "";
    if (ok) toast.success(ok === 1 ? "Foto enviada!" : `${ok} fotos enviadas!`);
    qc.invalidateQueries({ queryKey: qk });
  }

  function handleFileSelect(files: FileList | null) {
    if (!files?.length) return;
    const who = name.trim();
    if (!who) {
      setPendingFiles(files);
      setShowNameModal(true);
      return;
    }
    upload(files);
  }

  function handleNameSubmit() {
    if (!name.trim() || !pendingFiles) return;
    localStorage.setItem("memorias:name", name.trim());
    setShowNameModal(false);
    upload(pendingFiles);
    setPendingFiles(null);
  }

  async function heart(p: Photo) {
    try {
      await react({ data: { slug, token, photoId: p.id, visitorId: vid } });
      qc.invalidateQueries({ queryKey: qk });
    } catch (e) { toast.error(errMsg(e)); }
  }

  async function del(p: Photo) {
    if (!window.confirm("Excluir esta foto?")) return;
    try {
      await removePhoto({ data: { id: p.id } });
      setOpen(null);
      toast.success("Foto excluída");
      qc.invalidateQueries({ queryKey: qk });
    } catch (e) { toast.error(errMsg(e)); }
  }

  const photos = (q.data?.photos ?? []) as Photo[];
  const current = open ? photos.find((p) => p.id === open.id) ?? open : null;

  return (
    <div className="relative flex flex-col min-h-screen">
      {/* =========================
         HERO / FEATURED IMAGE
         ========================= */}
      <main className="relative min-h-screen overflow-hidden bg-[#09090b] pb-28 text-white">
      <section className="relative mx-auto h-[30vh] min-h-52 max-h-[360px] w-full overflow-hidden sm:h-[34vh] sm:px-6 sm:pt-5">
        <div className="relative h-full w-full overflow-hidden bg-zinc-900 sm:rounded-3xl sm:border sm:border-white/10">
          {coverUrl ? (
            <img src={coverUrl} alt={title} className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-zinc-800 via-zinc-900 to-[#16141b]">
              <Camera className="size-12 text-white/20" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/15" />
          <div className="absolute inset-x-0 bottom-0 px-6 pb-6 sm:px-10 sm:pb-8">
            <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.28em] text-white/70">Memórias</p>
            <h1 className="max-w-3xl text-3xl font-medium tracking-tight text-white drop-shadow sm:text-5xl">{title}</h1>
            {description && <p className="mt-2 max-w-2xl text-sm text-white/75 sm:text-base">{description}</p>}
          </div>
        </div>
      </section>

      <section className="mx-auto flex min-h-[55vh] w-full max-w-[1500px] flex-col justify-center overflow-hidden px-0 py-8 sm:px-8 sm:py-10">
        <div className="mb-5 flex items-end justify-between px-6 sm:px-2">
          <div>
            <p className="text-[10px] uppercase tracking-[0.25em] text-white/40">A coleção</p>
            <p className="mt-1 text-sm text-white/65">{photos.length} {photos.length === 1 ? "memória" : "memórias"}</p>
          </div>
          {photos.length > 0 && <span className="font-mono text-xs tracking-widest text-white/50">{String(currentSlide + 1).padStart(2, "0")} <span className="text-white/25">/</span> {String(photos.length).padStart(2, "0")}</span>}
        </div>
        {q.error ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-8">
            <p className="text-destructive mb-4">Não foi possível carregar as fotos.</p>
            <Button variant="outline" onClick={() => q.refetch()}>Tentar novamente</Button>
          </div>
        ) : q.isLoading ? (
          <div className="flex flex-col items-center justify-center h-full">
            <div className="h-10 w-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
            <p className="text-muted-foreground text-sm mt-4">Carregando fotos…</p>
          </div>
        ) : photos.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-8">
            <div className="w-20 h-20 rounded-full bg-muted/50 flex items-center justify-center mb-6">
              <Camera className="size-10 text-muted-foreground" />
            </div>
            <h2 className="text-2xl font-medium mb-2">Nenhuma foto ainda</h2>
            <p className="text-muted-foreground">Seja o primeiro a enviar uma foto para esta galeria</p>
          </div>
        ) : (
          <Carousel
            opts={{ loop: photos.length > 1 }}
            setApi={(api) => {
              if (!api) return;
              setCurrentSlide(api.selectedScrollSnap());
              api.on("select", () => {
                setCurrentSlide(api.selectedScrollSnap());
              });
            }}
            className="w-full"
          >
            <CarouselContent className="items-center py-5">
              {photos.map((p, index) => (
                <CarouselItem key={p.id} className="basis-[82%] pl-3 transition-all duration-500 sm:basis-[68%] sm:pl-5 lg:basis-[56%]">
                  <article className={cn("relative overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-[0_24px_70px_rgba(0,0,0,0.55)] transition-all duration-500", index === currentSlide ? "scale-100 opacity-100" : "scale-[0.92] opacity-55")}>
                    <button className="flex h-[54vh] max-h-[620px] min-h-[320px] w-full items-center justify-center bg-black/30 p-3 sm:h-[58vh] sm:p-5" onClick={() => setOpen(p)} aria-label={`Ver foto de ${p.uploaderName}`}>
                      <img src={p.url} alt={`Foto de ${p.uploaderName}`} className="max-h-full max-w-full rounded-xl object-contain shadow-2xl" />
                    </button>
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-5 pb-4 pt-12 sm:px-7 sm:pb-5">
                      <span className="truncate pr-4 text-sm font-medium text-white/90">{p.uploaderName}</span>
                      <div className="flex shrink-0 items-center gap-2">
                        <button onClick={() => heart(p)} aria-label="Curtir foto" className="flex h-10 items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3 text-white backdrop-blur transition hover:bg-white/15">
                          <Heart className={cn("size-4", p.reacted && "fill-rose-400 text-rose-400")} />{p.reactions > 0 && <span className="text-xs">{p.reactions}</span>}
                        </button>
                        <button onClick={() => setOpen(p)} aria-label="Ver comentários" className="flex h-10 items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3 text-white backdrop-blur transition hover:bg-white/15">
                          <MessageCircle className="size-4" />{p.comments > 0 && <span className="text-xs">{p.comments}</span>}
                        </button>
                      </div>
                    </div>
                  </article>
                </CarouselItem>
              ))}
            </CarouselContent>
            <CarouselPrevious
              className="absolute left-0 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-black/30 border-0 text-white hover:bg-black/50 hover:text-white transition-all z-20"
            />
            <CarouselNext
              className="absolute right-0 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-black/30 border-0 text-white hover:bg-black/50 hover:text-white transition-all z-20"
            />
          </Carousel>
        )}
      </section>

      {/* =========================
         FLOATING CAMERA BUTTON
         ========================= */}
      <div className="fixed bottom-6 right-6 z-30 flex flex-col items-end gap-3">
        {showUploadMenu && (
          <div className="flex flex-col gap-3 mb-2 animate-in fade-in slide-in-from-bottom-2 duration-200">
            <Button
              variant="secondary"
              size="lg"
              className="h-12 rounded-full shadow-lg gap-3 pr-5 bg-card/90 backdrop-blur border border-border hover:bg-card transition-all"
              onClick={() => { setShowUploadMenu(false); libRef.current?.click(); }}
              disabled={!!uploading}
            >
              <ImagePlus className="size-5" />
              <span>Escolher da Galeria</span>
            </Button>
            <Button
              variant="secondary"
              size="lg"
              className="h-12 rounded-full shadow-lg gap-3 pr-5 bg-card/90 backdrop-blur border border-border hover:bg-card transition-all"
              onClick={() => { setShowUploadMenu(false); camRef.current?.click(); }}
              disabled={!!uploading}
            >
              <Camera className="size-5" />
              <span>Tirar Foto</span>
            </Button>
          </div>
        )}
        <Button
          size="icon"
          className={cn(
            "h-14 w-14 rounded-full shadow-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-all duration-300",
            showUploadMenu && "rotate-45"
          )}
          onClick={() => setShowUploadMenu(!showUploadMenu)}
          disabled={!!uploading}
        >
          {showUploadMenu ? (
            <X className="size-6" />
          ) : (
            <Camera className="size-6" />
          )}
        </Button>
      </div>

      {/* =========================
         HIDDEN FILE INPUTS
         ========================= */}
      <input ref={libRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => handleFileSelect(e.target.files)} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => handleFileSelect(e.target.files)} />

      {/* =========================
         NAME INPUT MODAL
         ========================= */}
      <Dialog open={showNameModal} onOpenChange={setShowNameModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Digite seu nome</DialogTitle>
            <DialogDescription>Como você quer ser identificado nesta galeria?</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Input
              placeholder="Seu nome"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              autoFocus
              className="h-12"
              onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) handleNameSubmit(); }}
            />
            <Button className="w-full h-11" onClick={handleNameSubmit} disabled={!name.trim()}>
              Enviar foto
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* =========================
         PHOTO DETAIL DIALOG
         ========================= */}
      <Dialog open={!!current} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[95vh] overflow-y-auto p-0 sm:max-w-3xl">
          {current && (
            <div className="flex flex-col">
              <img src={current.url} alt={`Foto de ${current.uploaderName}`} className="w-full object-contain max-h-[70vh] bg-black" />
              <div className="p-4 space-y-4 bg-card">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Enviada por {current.uploaderName}</span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" onClick={() => heart(current)} className="gap-1.5">
                      <Heart className={current.reacted ? "fill-primary text-primary" : ""} size={16} />{current.reactions > 0 && <span>{current.reactions}</span>}
                    </Button>
                    {isOwner && <Button size="sm" variant="ghost" onClick={() => del(current)} aria-label="Excluir foto"><Trash2 size={16} /></Button>}
                  </div>
                </div>
                <Comments slug={slug} token={token} photoId={current.id} name={name} setName={setName} onPosted={() => qc.invalidateQueries({ queryKey: qk })} />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* =========================
         LOADING OVERLAY
         ========================= */}
      {uploading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 bg-card p-6 rounded-xl shadow-xl border border-border">
            <div className="h-8 w-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
            <p className="text-sm text-muted-foreground">{uploading}</p>
          </div>
        </div>
      )}
      </main>
    </div>
  );
}

function Comments({ slug, token, photoId, name, setName, onPosted }: {
  slug: string; token: string; photoId: string; name: string; setName: (s: string) => void; onPosted: () => void;
}) {
  const list = useServerFn(listComments);
  const post = useServerFn(addComment);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ["comments", photoId], queryFn: () => list({ data: { slug, token, photoId } }), refetchInterval: 20000 });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { toast.error("Digite seu nome."); return; }
    if (!body.trim()) return;
    setBusy(true);
    try {
      await post({ data: { slug, token, photoId, name, body } });
      localStorage.setItem("memorias:name", name.trim());
      setBody("");
      q.refetch();
      onPosted();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {q.data?.length === 0 && <li className="text-sm text-muted-foreground">Nenhum comentário ainda.</li>}
        {q.data?.map((c) => (
          <li key={c.id} className="rounded-lg bg-muted px-3 py-2 text-sm">
            <span className="font-medium">{c.author_name}</span> {c.body}
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="space-y-2">
        <Input placeholder="Seu nome" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="Seu nome" />
        <Textarea placeholder="Deixe um recado…" value={body} maxLength={500} onChange={(e) => setBody(e.target.value)} aria-label="Comentário" />
        <Button type="submit" className="w-full" disabled={busy || !body.trim()}>{busy ? "Enviando…" : "Comentar"}</Button>
      </form>
    </div>
  );
}