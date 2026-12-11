"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const BUCKET = "galeri";
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_SIZE = 1600;
const JPEG_QUALITY = 0.8;

// Perkecil foto di browser sebelum diunggah. Hasilnya selalu JPG.
async function resizeImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIZE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);

  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (bitmap.close) bitmap.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Gagal memproses gambar"))),
      "image/jpeg",
      JPEG_QUALITY
    );
  });
}

export default function AdminPage() {
  const supabase = createClient();
  const router = useRouter();
  const fileInput = useRef(null);

  const [status, setStatus] = useState("loading");
  const [umkm, setUmkm] = useState([]);
  const [kegiatan, setKegiatan] = useState([]);
  const [galeri, setGaleri] = useState([]);
  const [toast, setToast] = useState("");

  const [umkmForm, setUmkmForm] = useState({ nama: "", rt: "RT 01" });
  const [kegiatanForm, setKegiatanForm] = useState({ judul: "", tanggal: "", deskripsi: "" });

  const [galeriJudul, setGaleriJudul] = useState("");
  const [galeriFiles, setGaleriFiles] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });

  function notify(text) {
    setToast(text);
    setTimeout(() => setToast(""), 3000);
  }

  async function loadAll() {
    const [u, k, g] = await Promise.all([
      supabase.from("umkm").select("*").order("rt").order("nama"),
      supabase.from("kegiatan").select("*").order("tanggal", { ascending: false }),
      supabase.from("galeri").select("*").order("created_at", { ascending: false }),
    ]);
    setUmkm(u.data || []);
    setKegiatan(k.data || []);
    setGaleri(g.data || []);
  }

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.replace("/admin/login");
        return;
      }
      const { data: isAdmin } = await supabase.rpc("is_admin");
      if (!isAdmin) {
        setStatus("denied");
        return;
      }
      await loadAll();
      setStatus("ok");
    })();
  }, []);

  async function addUmkm(e) {
    e.preventDefault();
    const { error } = await supabase.from("umkm").insert(umkmForm);
    if (error) return notify("Gagal: " + error.message);
    setUmkmForm({ nama: "", rt: umkmForm.rt });
    notify("UMKM ditambahkan");
    loadAll();
  }

  async function delUmkm(id) {
    if (!confirm("Hapus UMKM ini?")) return;
    await supabase.from("umkm").delete().eq("id", id);
    loadAll();
  }

  async function addKegiatan(e) {
    e.preventDefault();
    const { error } = await supabase.from("kegiatan").insert({
      judul: kegiatanForm.judul,
      deskripsi: kegiatanForm.deskripsi || null,
      tanggal: kegiatanForm.tanggal || null,
    });
    if (error) return notify("Gagal: " + error.message);
    setKegiatanForm({ judul: "", tanggal: "", deskripsi: "" });
    notify("Kegiatan ditambahkan");
    loadAll();
  }

  async function delKegiatan(id) {
    if (!confirm("Hapus kegiatan ini?")) return;
    await supabase.from("kegiatan").delete().eq("id", id);
    loadAll();
  }

  function addFiles(list) {
    const files = Array.from(list || []);
    const valid = files.filter((f) => ACCEPTED_TYPES.includes(f.type));
    const skipped = files.length - valid.length;
    if (valid.length) setGaleriFiles((prev) => [...prev, ...valid]);
    if (skipped) notify(`${skipped} file dilewati (hanya JPG, PNG, atau WEBP)`);
  }

  async function uploadGaleri(e) {
    e.preventDefault();
    if (!galeriFiles.length) return notify("Pilih foto dulu");

    const total = galeriFiles.length;
    const failed = [];
    setUploading(true);
    setProgress({ done: 0, total });

    for (let i = 0; i < total; i++) {
      const file = galeriFiles[i];
      try {
        const blob = await resizeImage(file);
        const base = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${Date.now()}-${i}-${base}.jpg`;

        const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg" });
        if (up.error) throw new Error(up.error.message);

        const fromName = file.name.replace(/\.[^.]+$/, "").replace(/[-_]/g, " ");
        const judul = galeriJudul.trim()
          ? (total > 1 ? `${galeriJudul.trim()} ${i + 1}` : galeriJudul.trim())
          : fromName;

        const { error } = await supabase.from("galeri").insert({ judul, file_path: path });
        if (error) {
          await supabase.storage.from(BUCKET).remove([path]);
          throw new Error(error.message);
        }
      } catch (err) {
        failed.push(`${file.name}: ${err.message}`);
      }
      setProgress({ done: i + 1, total });
    }

    setUploading(false);
    setGaleriFiles([]);
    setGaleriJudul("");
    if (fileInput.current) fileInput.current.value = "";
    loadAll();

    if (failed.length) {
      alert(`${failed.length} dari ${total} foto gagal diunggah:\n\n` + failed.join("\n"));
    } else {
      notify(`${total} foto berhasil diunggah`);
    }
  }

  async function delGaleri(item) {
    if (!confirm("Hapus foto ini?")) return;
    await supabase.storage.from(BUCKET).remove([item.file_path]);
    await supabase.from("galeri").delete().eq("id", item.id);
    loadAll();
  }

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/admin/login");
  }

  if (status === "loading") {
    return <main className="container"><p className="muted">Memuat...</p></main>;
  }

  if (status === "denied") {
    return (
      <main className="container">
        <div className="card">
          <h2>Akses ditolak</h2>
          <p className="muted">Akun ini belum terdaftar sebagai admin. Hubungi tim pengelola.</p>
          <button className="ghost" onClick={signOut}>Keluar</button>
        </div>
      </main>
    );
  }

  return (
    <main className="container">
      <div className="topbar">
        <h1>Dashboard Randukuning</h1>
        <button className="ghost" onClick={signOut}>Keluar</button>
      </div>

      <section className="card">
        <h2>UMKM</h2>
        <form onSubmit={addUmkm}>
          <input
            placeholder="Nama usaha"
            value={umkmForm.nama}
            onChange={(e) => setUmkmForm({ ...umkmForm, nama: e.target.value })}
            required
          />
          <select value={umkmForm.rt} onChange={(e) => setUmkmForm({ ...umkmForm, rt: e.target.value })}>
            <option>RT 01</option>
            <option>RT 02</option>
            <option>RT 03</option>
          </select>
          <button type="submit">Tambah UMKM</button>
        </form>
        <ul className="list">
          {umkm.map((u) => (
            <li key={u.id}>
              <span>{u.nama} <span className="muted">({u.rt})</span></span>
              <button className="danger" onClick={() => delUmkm(u.id)}>Hapus</button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Kegiatan sosial</h2>
        <form onSubmit={addKegiatan}>
          <input
            placeholder="Judul kegiatan"
            value={kegiatanForm.judul}
            onChange={(e) => setKegiatanForm({ ...kegiatanForm, judul: e.target.value })}
            required
          />
          <input
            type="date"
            value={kegiatanForm.tanggal}
            onChange={(e) => setKegiatanForm({ ...kegiatanForm, tanggal: e.target.value })}
          />
          <textarea
            placeholder="Deskripsi singkat (opsional)"
            rows={3}
            value={kegiatanForm.deskripsi}
            onChange={(e) => setKegiatanForm({ ...kegiatanForm, deskripsi: e.target.value })}
          />
          <button type="submit">Tambah kegiatan</button>
        </form>
        <ul className="list">
          {kegiatan.map((k) => (
            <li key={k.id}>
              <span>{k.judul} <span className="muted">{k.tanggal || ""}</span></span>
              <button className="danger" onClick={() => delKegiatan(k.id)}>Hapus</button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Galeri</h2>
        <form onSubmit={uploadGaleri}>
          <div
            className={`dropzone${dragOver ? " over" : ""}`}
            onClick={() => !uploading && fileInput.current && fileInput.current.click()}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
          >
            <p>Seret foto ke sini, atau klik untuk memilih beberapa file sekaligus</p>
            <span className="muted">JPG, PNG, atau WEBP. Foto otomatis diperkecil sebelum diunggah.</span>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            hidden
            onChange={(e) => addFiles(e.target.files)}
          />
          {galeriFiles.length > 0 && (
            <p className="muted">{galeriFiles.length} foto siap diunggah</p>
          )}
          <input
            placeholder="Judul dasar (opsional, akan diberi nomor jika lebih dari satu)"
            value={galeriJudul}
            onChange={(e) => setGaleriJudul(e.target.value)}
            disabled={uploading}
          />
          <button type="submit" disabled={uploading || galeriFiles.length === 0}>
            {uploading ? `Mengunggah ${progress.done} dari ${progress.total}...` : "Unggah foto"}
          </button>
        </form>
        <div className="thumbs">
          {galeri.map((g) => (
            <div key={g.id}>
              <img
                src={supabase.storage.from(BUCKET).getPublicUrl(g.file_path).data.publicUrl}
                alt={g.judul}
                loading="lazy"
              />
              <span className="muted">{g.judul}</span>
              <button className="danger" onClick={() => delGaleri(g)}>Hapus</button>
            </div>
          ))}
        </div>
      </section>

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}
