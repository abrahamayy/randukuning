"use client";

import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  async function loginWithGoogle() {
    const supabase = createClient();
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  }

  return (
    <main className="container" style={{ maxWidth: 420, paddingTop: 96 }}>
      <div className="card">
        <h1>Login admin</h1>
        <p className="muted">Masuk dengan akun Google yang sudah terdaftar sebagai admin.</p>
        <button onClick={loginWithGoogle}>Masuk dengan Google</button>
      </div>
    </main>
  );
}
