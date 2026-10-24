import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { MessageCircle, Camera, ImagePlus, Trash2, X } from "lucide-react";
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
import { Carousel, CarouselContent, CarouselItem } from "@/components/ui/carousel";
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

  if (token) return <Photos slug={slug} token={token} title={q.data.title} onExpired={() => saveToken(null)} />;

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[linear-gradient(135deg,#050505_0%,#180914_52%,#090706_100%)] px-5 py-10">
      <div aria-hidden="true" className="pointer-events-none absolute -left-32 -top-32 size-96 rounded-full bg-pink-600/15 blur-[110px]" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -right-28 size-[28rem] rounded-full bg-orange-500/10 blur-[120px]" />
      <form onSubmit={submit} className="relative w-full max-w-md space-y-5 rounded-3xl border border-white/10 bg-black/55 p-7 shadow-[0_24px_90px_rgba(0,0,0,0.6)] backdrop-blur-xl sm:p-9">
        <div className="space-y-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-pink-300/80">Um álbum de memórias</p>
          <h1 className="bg-gradient-to-r from-rose-200 via-pink-300 to-orange-200 bg-clip-text text-4xl leading-tight text-transparent sm:text-5xl">{q.data.title}</h1>
        </div>
        {q.data.description && <p className="text-sm leading-relaxed text-rose-100/70">{q.data.description}</p>}
        {q.data.hasPassword && (
          <Input type="password" placeholder="Senha da galeria" value={password} onChange={(e) => setPassword(e.target.value)} className="h-12 border-white/15 bg-white/5 text-white placeholder:text-rose-100/40 focus-visible:ring-pink-400" aria-label="Senha da galeria" />
        )}
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <Button type="submit" className="h-12 w-full border-0 bg-gradient-to-r from-pink-600 via-rose-500 to-orange-400 font-semibold text-white shadow-lg shadow-pink-950/30 transition hover:brightness-110" disabled={busy}>{busy ? "Abrindo…" : "Entrar na galeria"}</Button>
      </form>
    </main>
  );
}

type ReactionType = "like" | "fire" | "cheers" | "confetti" | "love";
type Photo = { id: string; url: string; uploaderName: string; reactions: number; reacted: boolean; reactionCounts: Record<ReactionType, number>; myReaction: ReactionType | null; comments: number };
const reactionOptions: { type: ReactionType; label: string; emoji: string }[] = [
  { type: "like", label: "Curtir", emoji: "❤️" },
  { type: "fire", label: "Fogo", emoji: "🔥" },
  { type: "cheers", label: "Brindar", emoji: "🥂" },
  { type: "confetti", label: "Comemorar", emoji: "🎉" },
  { type: "love", label: "Apaixonado", emoji: "😍" },
];

function Photos({ slug, token, title, onExpired }: { slug: string; token: string; title: string; onExpired: () => void }) {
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

  async function reactToPhoto(p: Photo, reactionType: ReactionType) {
    try {
      await react({ data: { slug, token, photoId: p.id, visitorId: vid, reactionType } });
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
      <main className="relative min-h-screen overflow-hidden bg-[linear-gradient(135deg,#050505_0%,#180914_52%,#090706_100%)] pb-28 text-white">
        <div aria-hidden="true" className="pointer-events-none absolute -left-32 -top-32 z-0 size-96 rounded-full bg-pink-600/15 blur-[110px]" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -right-28 z-0 size-[28rem] rounded-full bg-orange-500/10 blur-[120px]" />
        <header className="relative z-10 mx-auto w-full max-w-[1500px] px-6 pb-1 pt-6 text-center sm:px-10 sm:pt-8">
          <h1 className="bg-gradient-to-r from-rose-100 via-pink-200 to-orange-200 bg-clip-text text-2xl font-medium tracking-tight text-transparent sm:text-4xl">{title}</h1>
        </header>
      <section className="relative z-10 mx-auto flex min-h-[calc(100vh-90px)] w-full max-w-[1500px] flex-col justify-center overflow-hidden px-0 py-2 sm:px-8 sm:py-3">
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
            opts={{ loop: photos.length > 1, align: "center", duration: 32 }}
            setApi={(api) => {
              if (!api) return;
              setCurrentSlide(api.selectedScrollSnap());
              api.on("select", () => {
                setCurrentSlide(api.selectedScrollSnap());
              });
            }}
            className="w-full"
          >
            <CarouselContent className="items-center overflow-visible py-5">
              {photos.map((p, index) => (
                <CarouselItem key={p.id} className={cn("basis-[78%] pl-0 transition-all duration-500 sm:basis-[68%] lg:basis-[58%]", index > 0 && "-ml-[12%]", index === currentSlide ? "relative z-10 scale-100 opacity-100" : "relative z-0 scale-[0.94] opacity-75")}>
                  <article className="relative overflow-hidden rounded-xl transition-transform duration-500">
                    <button className="flex h-[68vh] max-h-[760px] min-h-[320px] w-full items-center justify-center bg-transparent p-0 sm:h-[72vh]" onClick={() => setOpen(p)} aria-label={`Ver foto de ${p.uploaderName}`}>
                      <img src={p.url} alt={`Foto de ${p.uploaderName}`} className="max-h-full max-w-full rounded-xl object-contain" />
                    </button>
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-5 pb-4 pt-12 sm:px-7 sm:pb-5">
                      <span className="truncate pr-4 text-sm font-medium text-white/90">{p.uploaderName}</span>
                      <div className="flex shrink-0 items-center gap-1">
                        {reactionOptions.map((option) => (
                          <button key={option.type} onClick={() => reactToPhoto(p, option.type)} aria-label={`${option.label}: ${p.reactionCounts[option.type] ?? 0}`} aria-pressed={p.myReaction === option.type} className={cn("flex h-9 min-w-9 items-center justify-center gap-1 rounded-full px-2 text-white transition hover:bg-white/15", p.myReaction === option.type && "bg-pink-500/25 ring-1 ring-pink-300/50")}>
                            <span aria-hidden="true" className="text-base">{option.emoji}</span>
                            {(p.reactionCounts[option.type] ?? 0) > 0 && <span className="text-[10px]">{p.reactionCounts[option.type]}</span>}
                          </button>
                        ))}
                        <button onClick={() => setOpen(p)} aria-label="Ver comentários" className="flex h-9 items-center gap-1 rounded-full bg-black/35 px-2 text-white backdrop-blur transition hover:bg-white/15">
                          <MessageCircle className="size-4" />{p.comments > 0 && <span className="text-xs">{p.comments}</span>}
                        </button>
                      </div>
                    </div>
                  </article>
                </CarouselItem>
              ))}
            </CarouselContent>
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
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    {reactionOptions.map((option) => (
                      <button key={option.type} onClick={() => reactToPhoto(current, option.type)} aria-label={`${option.label}: ${current.reactionCounts[option.type] ?? 0}`} aria-pressed={current.myReaction === option.type} className={cn("flex h-9 items-center gap-1 rounded-full px-2 text-sm transition hover:bg-muted", current.myReaction === option.type && "bg-pink-500/15 text-pink-300")}>
                        <span aria-hidden="true">{option.emoji}</span>
                        {(current.reactionCounts[option.type] ?? 0) > 0 && <span className="text-xs">{current.reactionCounts[option.type]}</span>}
                      </button>
                    ))}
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