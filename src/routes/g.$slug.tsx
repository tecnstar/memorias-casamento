import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Heart, MessageCircle, Camera, ImagePlus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  addComment, confirmUpload, createUpload, deletePhoto, enterGallery,
  getGalleryLanding, listComments, listPhotos, toggleReaction,
} from "@/lib/gallery.functions";
import { validateImage } from "@/lib/gallery-rules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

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
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="mb-6 text-center text-4xl">{title}</h1>
      <section className="mx-auto mb-8 max-w-md space-y-3 rounded-2xl border bg-card p-4">
        <Input placeholder="Seu nome" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="h-11" aria-label="Seu nome" />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-11" disabled={!!uploading} onClick={() => libRef.current?.click()}><ImagePlus /> Galeria</Button>
          <Button variant="outline" className="h-11" disabled={!!uploading} onClick={() => camRef.current?.click()}><Camera /> Câmera</Button>
        </div>
        <input ref={libRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => upload(e.target.files)} />
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => upload(e.target.files)} />
        {uploading && <p className="text-center text-sm text-muted-foreground">{uploading}</p>}
      </section>

      {q.isLoading && <p className="text-center text-muted-foreground">Carregando fotos…</p>}
      {q.data && photos.length === 0 && <p className="text-center text-muted-foreground">Nenhuma foto ainda — seja o primeiro a enviar!</p>}
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {photos.map((p) => (
          <li key={p.id} className="overflow-hidden rounded-xl border bg-card">
            <button className="block aspect-square w-full" onClick={() => setOpen(p)} aria-label={`Abrir foto de ${p.uploaderName}`}>
              <img src={p.url} alt={`Foto de ${p.uploaderName}`} loading="lazy" className="h-full w-full object-cover" />
            </button>
            <div className="flex items-center justify-between px-2 py-1.5 text-sm">
              <span className="truncate text-muted-foreground">{p.uploaderName}</span>
              <span className="flex items-center gap-2">
                <button onClick={() => heart(p)} className="flex items-center gap-1" aria-label="Curtir">
                  <Heart className={`size-4 ${p.reacted ? "fill-primary text-primary" : ""}`} />{p.reactions}
                </button>
                <span className="flex items-center gap-1"><MessageCircle className="size-4" />{p.comments}</span>
              </span>
            </div>
          </li>
        ))}
      </ul>

      <Dialog open={!!current} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[95vh] overflow-y-auto p-3 sm:max-w-2xl">
          {current && (
            <>
              <DialogTitle className="sr-only">Foto de {current.uploaderName}</DialogTitle>
              <img src={current.url} alt={`Foto de ${current.uploaderName}`} className="max-h-[60vh] w-full rounded-lg object-contain" />
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Enviada por {current.uploaderName}</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => heart(current)}>
                    <Heart className={current.reacted ? "fill-primary text-primary" : ""} /> {current.reactions}
                  </Button>
                  {isOwner && <Button size="sm" variant="ghost" onClick={() => del(current)} aria-label="Excluir foto"><Trash2 /></Button>}
                </div>
              </div>
              <Comments slug={slug} token={token} photoId={current.id} name={name} setName={setName} onPosted={() => qc.invalidateQueries({ queryKey: qk })} />
            </>
          )}
        </DialogContent>
      </Dialog>
    </main>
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
