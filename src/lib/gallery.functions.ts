import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ALLOWED_TYPES, MAX_BYTES, extFor } from "./gallery-rules";

const BUCKET = "media";
const SESSION_DAYS = 7;
const SIGNED_URL_SECONDS = 60 * 60;
type PhotoReactionType = "like" | "fire" | "cheers" | "confetti" | "love";

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomHex(bytes = 32) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function str(v: unknown, name: string, max: number, min = 1) {
  if (typeof v !== "string") throw new Error(`${name} é obrigatório`);
  const t = v.trim();
  if (t.length < min || t.length > max) throw new Error(`${name} deve ter de ${min} a ${max} caracteres`);
  return t;
}

async function issueSession(galleryId: string) {
  const db = await admin();
  const token = randomHex();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  const { error } = await db
    .from("gallery_sessions")
    .insert({ token_hash: await sha256(token), gallery_id: galleryId, expires_at: expires });
  if (error) throw new Error("Não foi possível abrir a galeria");
  return token;
}

/** Validates a visitor access token for the gallery with this slug. Returns gallery id. */
async function requireAccess(slug: string, token: string) {
  if (typeof token !== "string" || token.length !== 64) throw new Error("ACCESS_DENIED");
  const db = await admin();
  const { data } = await db
    .from("gallery_sessions")
    .select("gallery_id, expires_at, galleries!inner(slug)")
    .eq("token_hash", await sha256(token))
    .maybeSingle();
  const g = data?.galleries as unknown as { slug: string } | undefined;
  if (!data || !g || g.slug !== slug || new Date(data.expires_at) < new Date()) {
    throw new Error("ACCESS_DENIED");
  }
  return data.gallery_id;
}

async function signedUrl(path: string | null) {
  if (!path) return null;
  const db = await admin();
  const { data } = await db.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  return data?.signedUrl ?? null;
}

// ---------- Public (visitor) ----------

export const getGalleryLanding = createServerFn({ method: "GET" })
  .inputValidator((d: { slug: string }) => ({ slug: str(d.slug, "slug", 64) }))
  .handler(async ({ data }) => {
    const db = await admin();
    const { data: g } = await db
      .from("galleries")
      .select("id, title, description, background_image_path, password_hash, is_published")
      .eq("slug", data.slug)
      .maybeSingle();
    if (!g || !g.is_published) return null;
    return {
      title: g.title,
      description: g.description,
      hasPassword: !!g.password_hash,
      coverUrl: await signedUrl(g.background_image_path),
    };
  });

export const enterGallery = createServerFn({ method: "POST" })
  .inputValidator((d: { slug: string; password: string }) => ({
    slug: str(d.slug, "slug", 64),
    password: typeof d.password === "string" ? d.password.slice(0, 200) : "",
  }))
  .handler(async ({ data }) => {
    const db = await admin();
    const { data: g } = await db
      .from("galleries")
      .select("id, is_published, password_hash")
      .eq("slug", data.slug)
      .maybeSingle();
    if (!g || !g.is_published) throw new Error("Galeria não encontrada");
    if (!g.password_hash) return { token: await issueSession(g.id) };
    const ip = (getRequestHeader("cf-connecting-ip") || getRequestHeader("x-forwarded-for") || "unknown")
      .split(",")[0]?.trim() || "unknown";
    const since = new Date(Date.now() - 15 * 60e3).toISOString();
    const { count } = await db
      .from("password_attempts")
      .select("id", { count: "exact", head: true })
      .eq("gallery_id", g.id)
      .eq("ip", ip)
      .gte("created_at", since);
    if ((count ?? 0) >= 10) throw new Error("Muitas tentativas. Tente novamente em 15 minutos.");
    const { data: ok } = await db.rpc("check_gallery_password", {
      _gallery_id: g.id,
      _password: data.password,
    });
    if (!ok) {
      await db.from("password_attempts").insert({ gallery_id: g.id, ip });
      throw new Error("Senha incorreta");
    }
    return { token: await issueSession(g.id) };
  });

type Access = { slug: string; token: string };
const access = (d: Access) => ({ slug: str(d.slug, "slug", 64), token: String(d.token ?? "") });

export const listPhotos = createServerFn({ method: "POST" })
  .inputValidator((d: Access & { visitorId: string }) => ({
    ...access(d),
    visitorId: String(d.visitorId ?? "").slice(0, 64),
  }))
  .handler(async ({ data }) => {
    const galleryId = await requireAccess(data.slug, data.token);
    const db = await admin();
    const { data: g } = await db
      .from("galleries")
      .select("title")
      .eq("id", galleryId)
      .single();
    const { data: photos, error } = await db
      .from("photos")
      .select("id, storage_path, uploader_name, created_at, reactions(visitor_id, reaction_type), comments(count)")
      .eq("gallery_id", galleryId)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error("Não foi possível carregar as fotos");
    const paths = (photos ?? []).map((p) => p.storage_path);
    const { data: urls } = paths.length
      ? await db.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS)
      : { data: [] as { signedUrl: string }[] };
    return {
      title: g?.title ?? "",
      photos: (photos ?? []).map((p, i) => {
        const r = (p.reactions ?? []) as { visitor_id: string; reaction_type: PhotoReactionType }[];
        const c = (p.comments ?? []) as unknown as { count: number }[];
        const reactionCounts: Record<PhotoReactionType, number> = { like: 0, fire: 0, cheers: 0, confetti: 0, love: 0 };
        for (const reaction of r) reactionCounts[reaction.reaction_type]++;
        return {
          id: p.id,
          url: urls?.[i]?.signedUrl ?? "",
          uploaderName: p.uploader_name,
          createdAt: p.created_at,
          reactions: r.length,
          reacted: r.some((x) => x.visitor_id === data.visitorId),
          myReaction: r.find((x) => x.visitor_id === data.visitorId)?.reaction_type ?? null,
          reactionCounts,
          comments: c[0]?.count ?? 0,
        };
      }),
    };
  });

async function photoInGallery(photoId: string, galleryId: string) {
  const db = await admin();
  const { data } = await db
    .from("photos")
    .select("id")
    .eq("id", photoId)
    .eq("gallery_id", galleryId)
    .maybeSingle();
  if (!data) throw new Error("Foto não encontrada");
}

export const listComments = createServerFn({ method: "POST" })
  .inputValidator((d: Access & { photoId: string }) => ({ ...access(d), photoId: str(d.photoId, "photo", 64) }))
  .handler(async ({ data }) => {
    const galleryId = await requireAccess(data.slug, data.token);
    await photoInGallery(data.photoId, galleryId);
    const db = await admin();
    const { data: rows } = await db
      .from("comments")
      .select("id, author_name, body, created_at")
      .eq("photo_id", data.photoId)
      .order("created_at");
    return rows ?? [];
  });

export const addComment = createServerFn({ method: "POST" })
  .inputValidator((d: Access & { photoId: string; name: string; body: string }) => ({
    ...access(d),
    photoId: str(d.photoId, "photo", 64),
    name: str(d.name, "Nome", 60),
    body: str(d.body, "Comentário", 500),
  }))
  .handler(async ({ data }) => {
    const galleryId = await requireAccess(data.slug, data.token);
    await photoInGallery(data.photoId, galleryId);
    const db = await admin();
    const { error } = await db
      .from("comments")
      .insert({ photo_id: data.photoId, author_name: data.name, body: data.body });
    if (error) throw new Error("Não foi possível enviar o comentário");
    return { ok: true };
  });

export const toggleReaction = createServerFn({ method: "POST" })
  .inputValidator((d: Access & { photoId: string; visitorId: string; reactionType: string }) => {
    const allowed: PhotoReactionType[] = ["like", "fire", "cheers", "confetti", "love"];
    if (!allowed.includes(d.reactionType as PhotoReactionType)) throw new Error("Reação inválida");
    return {
      ...access(d),
      photoId: str(d.photoId, "photo", 64),
      visitorId: str(d.visitorId, "visitor", 64, 8),
      reactionType: d.reactionType as PhotoReactionType,
    };
  })
  .handler(async ({ data }) => {
    const galleryId = await requireAccess(data.slug, data.token);
    await photoInGallery(data.photoId, galleryId);
    const db = await admin();
    const { data: existing } = await db
      .from("reactions")
      .select("id, reaction_type")
      .eq("photo_id", data.photoId)
      .eq("visitor_id", data.visitorId)
      .maybeSingle();
    if (existing?.reaction_type === data.reactionType) {
      await db.from("reactions").delete().eq("id", existing.id);
      return { reactionType: null };
    }
    if (existing) {
      await db.from("reactions").update({ reaction_type: data.reactionType }).eq("id", existing.id);
    } else {
      await db.from("reactions").insert({ photo_id: data.photoId, visitor_id: data.visitorId, reaction_type: data.reactionType });
    }
    return { reactionType: data.reactionType };
  });

export const createUpload = createServerFn({ method: "POST" })
  .inputValidator((d: Access & { contentType: string; size: number }) => ({
    ...access(d),
    contentType: String(d.contentType),
    size: Number(d.size),
  }))
  .handler(async ({ data }) => {
    const galleryId = await requireAccess(data.slug, data.token);
    if (!ALLOWED_TYPES.includes(data.contentType)) throw new Error("Apenas imagens JPEG, PNG ou WebP");
    if (!(data.size > 0 && data.size <= MAX_BYTES)) throw new Error("A imagem deve ter menos de 10 MB");
    const path = `${galleryId}/${crypto.randomUUID()}.${extFor(data.contentType)}`;
    const db = await admin();
    const { data: up, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !up) throw new Error("Não foi possível iniciar o envio");
    return { path, uploadToken: up.token };
  });

export const confirmUpload = createServerFn({ method: "POST" })
  .inputValidator((d: Access & { path: string; uploaderName: string }) => ({
    ...access(d),
    path: str(d.path, "path", 200),
    uploaderName: str(d.uploaderName, "Nome", 60),
  }))
  .handler(async ({ data }) => {
    const galleryId = await requireAccess(data.slug, data.token);
    const [folder, file] = data.path.split("/");
    if (folder !== galleryId || !file || data.path.split("/").length !== 2) throw new Error("Envio inválido");
    const db = await admin();
    const { data: list } = await db.storage.from(BUCKET).list(folder, { search: file, limit: 1 });
    const obj = list?.find((o) => o.name === file);
    const meta = obj?.metadata as { size?: number; mimetype?: string } | undefined;
    const valid = !!meta && (meta.size ?? 0) <= MAX_BYTES && ALLOWED_TYPES.includes(meta.mimetype ?? "");
    if (!valid) {
      if (obj) await db.storage.from(BUCKET).remove([data.path]);
      throw new Error("O envio falhou na validação");
    }
    const { error } = await db
      .from("photos")
      .insert({ gallery_id: galleryId, storage_path: data.path, uploader_name: data.uploaderName });
    if (error) {
      await db.storage.from(BUCKET).remove([data.path]);
      throw new Error("Não foi possível salvar a foto");
    }
    return { ok: true };
  });

// ---------- Owner ----------

export const listMyGalleries = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("owner_galleries")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const getMyGallery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: str(d.id, "id", 64) }))
  .handler(async ({ data, context }) => {
    const { data: g } = await context.supabase.from("owner_galleries").select("*").eq("id", data.id).maybeSingle();
    if (!g) throw new Error("Galeria não encontrada");
    return { ...g, coverUrl: await signedUrl(g.background_image_path) };
  });

export const createGallery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { title: string }) => ({ title: str(d.title, "Título", 120) }))
  .handler(async ({ data, context }) => {
    const { data: g, error } = await context.supabase
      .from("galleries")
      .insert({ title: data.title, owner_id: context.userId })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return g;
  });

export const updateGallery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      id: string;
      title: string;
      description: string;
      isPublished: boolean;
      backgroundImagePath: string | null;
      password?: string | null; // undefined = unchanged, "" or null = remove
    }) => ({
      id: str(d.id, "id", 64),
      title: str(d.title, "Título", 120),
      description: typeof d.description === "string" ? d.description.trim().slice(0, 1000) : "",
      isPublished: !!d.isPublished,
      backgroundImagePath: d.backgroundImagePath ? String(d.backgroundImagePath) : null,
      password: d.password === undefined ? undefined : (d.password ?? "").slice(0, 200),
    }),
  )
  .handler(async ({ data, context }) => {
    if (data.backgroundImagePath && !data.backgroundImagePath.startsWith(`covers/${context.userId}/`)) {
      throw new Error("Imagem de capa inválida");
    }
    if (data.password && data.password.length < 4) throw new Error("A senha deve ter pelo menos 4 caracteres");
    const { data: row, error } = await context.supabase
      .from("galleries")
      .update({
        title: data.title,
        description: data.description || null,
        is_published: data.isPublished,
        background_image_path: data.backgroundImagePath,
      })
      .eq("id", data.id)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Galeria não encontrada");
    const db = await admin();
    if (data.password !== undefined) {
      const { error: pe } = await db.rpc("set_gallery_password", { _gallery_id: data.id, _password: data.password });
      if (pe) throw new Error("Não foi possível definir a senha");
      await db.from("gallery_sessions").delete().eq("gallery_id", data.id);
    }
    if (!data.isPublished) await db.from("gallery_sessions").delete().eq("gallery_id", data.id);
    return { ok: true };
  });

export const deleteGallery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: str(d.id, "id", 64) }))
  .handler(async ({ data, context }) => {
    const { data: g } = await context.supabase
      .from("galleries")
      .select("id, background_image_path")
      .eq("id", data.id)
      .maybeSingle();
    if (!g) throw new Error("Galeria não encontrada");
    const db = await admin();
    const paths: string[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data: files } = await db.storage.from(BUCKET).list(g.id, { limit: 1000, offset });
      if (!files?.length) break;
      paths.push(...files.map((f) => `${g.id}/${f.name}`));
      if (files.length < 1000) break;
    }
    if (g.background_image_path) paths.push(g.background_image_path);
    for (let i = 0; i < paths.length; i += 100) await db.storage.from(BUCKET).remove(paths.slice(i, i + 100));
    const { error } = await context.supabase.from("galleries").delete().eq("id", g.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const ownerEnterGallery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: str(d.id, "id", 64) }))
  .handler(async ({ data, context }) => {
    const { data: g } = await context.supabase.from("galleries").select("id, slug").eq("id", data.id).maybeSingle();
    if (!g) throw new Error("Galeria não encontrada");
    return { slug: g.slug, token: await issueSession(g.id) };
  });

export const deleteComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: str(d.id, "id", 64) }))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase.from("comments").delete().eq("id", data.id).select("id");
    if (error || !rows?.length) throw new Error("Não permitido");
    return { ok: true };
  });

export const deletePhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => ({ id: str(d.id, "id", 64) }))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("photos")
      .delete()
      .eq("id", data.id)
      .select("storage_path");
    const photo = rows?.[0];
    if (error || !photo) throw new Error("Não permitido");
    const db = await admin();
    await db.storage.from(BUCKET).remove([photo.storage_path]);
    return { ok: true };
  });
