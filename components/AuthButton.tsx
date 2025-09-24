"use client";
import { useEffect, useState } from "react";
import { auth, googleProvider } from "@/lib/firebase";
import { signInWithPopup, signOut, onAuthStateChanged, User } from "firebase/auth";

export default function AuthButton() {
  const [user, setUser] = useState<User | null>(auth.currentUser);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, setUser);
    return () => unsub();
  }, []);

  async function handleSignIn() {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (e: any) {
      alert(`Google sign-in failed: ${e?.code ?? ""} ${e?.message ?? e}`);
      console.error(e);
    }
  }

  if (!user) {
    return <button className="button" onClick={handleSignIn}>Sign in with Google</button>;
  }

  return (
    <div className="row" style={{ alignItems: "center" }}>
      <span>Hi, {user.displayName || user.email}</span>
      <button className="button secondary" onClick={() => signOut(auth)}>Sign out</button>
    </div>
  );
}
