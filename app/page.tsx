"use client";

import { useEffect, useMemo, useState } from "react";
import { db, storage, auth } from "@/lib/firebase";
import { addDoc, collection, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, where, startAfter, DocumentSnapshot } from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import ListingCard from "@/components/ListingCard";
import AuthButton from "@/components/AuthButton";
import { onAuthStateChanged, User } from "firebase/auth";

type Listing = {
  id: string;
  title: string;
  price: number;
  description: string;
  tags: string[];
  photos: string[];
  sellerUid: string | null;
  sellerDisplayName?: string | null;
  sellerPhotoURL?: string | null;
};

const ALL_TAGS = ["furniture","electronics","books","clothing","kitchen","other"];

export default function Home() {
  const [user, setUser] = useState<User | null>(auth.currentUser);

  const PAGE_SIZE = 10;
  const [cursor, setCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(true);

  // form state
  const [title, setTitle] = useState("");
  const [price, setPrice] = useState<string>("");
  const [description, setDescription] = useState("");
  const [selTags, setSelTags] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);

  // search/filter
  const [qText, setQText] = useState("");
  const [filterTags, setFilterTags] = useState<string[]>([]);
  const [showMine, setShowMine] = useState(false);

  // data
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  // single loader function
  async function loadListingsPaged(opts: { reset?: boolean } = {}) {
  const { reset } = opts;
  setLoading(true);

  try {
    const base = collection(db, "listings");

    // Build constraints dynamically
    const constraints: any[] = [];

    // Server-side "Show mine" filter
    if (showMine && user) {
      constraints.push(where("sellerUid", "==", user.uid));
    }

    // Server-side tag OR filter (union). Only add if tags are selected.
    if (filterTags.length) {
      constraints.push(where("tags", "array-contains-any", filterTags));
    }

    // Sort newest first & paginate
    constraints.push(orderBy("createdAt", "desc"));
    constraints.push(limit(PAGE_SIZE));
    if (!reset && cursor) constraints.push(startAfter(cursor));

    const q = query(base, ...constraints);
    const snap = await getDocs(q);

    const batch: Listing[] = snap.docs.map((docu) => {
      const d = docu.data() as any;
      return {
        id: docu.id,
        title: d.title ?? "",
        price: d.price ?? 0,
        description: d.description ?? "",
        tags: d.tags ?? [],
        photos: d.photos ?? [],
        sellerUid: d.sellerUid ?? null,
        sellerDisplayName: d.sellerDisplayName ?? null,
        sellerPhotoURL: d.sellerPhotoURL ?? null,
      };
    });

    setListings((prev) => (reset ? batch : [...prev, ...batch]));

    const last = snap.docs[snap.docs.length - 1] || null;
    setCursor(last);
    setHasMore(!!last && batch.length === PAGE_SIZE);
  } catch (err: any) {
    console.error("loadListingsPaged failed:", err);

    // If Firestore asks for a composite index, retry without orderBy (won't need an index)
    try {
      const base = collection(db, "listings");
      const constraintsFallback: any[] = [];
      if (showMine && user) constraintsFallback.push(where("sellerUid", "==", user.uid));
      if (filterTags.length) constraintsFallback.push(where("tags", "array-contains-any", filterTags));
      constraintsFallback.push(limit(PAGE_SIZE));
      if (!opts.reset && cursor) constraintsFallback.push(startAfter(cursor));

      const qFallback = query(base, ...constraintsFallback);
      const snap = await getDocs(qFallback);

      const batch: Listing[] = snap.docs.map((docu) => {
        const d = docu.data() as any;
        return {
          id: docu.id,
          title: d.title ?? "",
          price: d.price ?? 0,
          description: d.description ?? "",
          tags: d.tags ?? [],
          photos: d.photos ?? [],
          sellerUid: d.sellerUid ?? null,
          sellerDisplayName: d.sellerDisplayName ?? null,
          sellerPhotoURL: d.sellerPhotoURL ?? null,
        };
      });

      // If we dropped orderBy, sort client-side so it still looks right
      batch.sort((a, b) => 0); // no-op if you don't store createdAt locally
      setListings((prev) => (opts.reset ? batch : [...prev, ...batch]));

      const last = snap.docs[snap.docs.length - 1] || null;
      setCursor(last);
      setHasMore(!!last && batch.length === PAGE_SIZE);
    } catch (e) {
      console.error("fallback failed:", e);
      alert("Failed to load listings. Check console for details (indexes).");
    }
  } finally {
    setLoading(false);
  }
}


  // single effect: react to auth & "showMine"
    useEffect(() => {
  const unsub = onAuthStateChanged(auth, async (u) => {
    setUser(u);
    if (u) {
      await setDoc(
        doc(db, "users", u.uid),
        {
          uid: u.uid,
          email: u.email ?? "",
          displayName: u.displayName ?? "",
          photoURL: u.photoURL ?? "",
          lastLoginAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
    setCursor(null);
    setHasMore(true);
    setListings([]);
    loadListingsPaged({ reset: true });
  });
  return () => unsub();
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [showMine, filterTags]); // 👈 add filterTags here

  // Also reset when search text / tag filters change (we still filter client-side)
  useEffect(() => {
    // Just re-rendering filtered results is enough; no need to refetch here.
  }, [qText, filterTags]);


  // client-side filter (text + tags)
  const filtered = useMemo(() => {
    if (!qText.trim()) return listings;
    const s = qText.toLowerCase();
    return listings.filter(r =>
      r.title.toLowerCase().includes(s) ||
      r.description.toLowerCase().includes(s)
    );
  }, [listings, qText]);


  function toggle(arr: string[], value: string) {
    return arr.includes(value) ? arr.filter(v => v !== value) : [...arr, value];
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!user) { alert("Please sign in first."); return; }
    setCreating(true);
    try {
      let photos: string[] = [];
      if (file) {
        const r = ref(storage, `listing_photos/${user.uid}/${Date.now()}_${file.name}`);
        await uploadBytes(r, file);
        const url = await getDownloadURL(r);
        photos = [url];
      }
      await addDoc(collection(db, "listings"), {
        title,
        price: Number(price) || 0,
        description,
        tags: selTags,
        photos,
        sellerUid: user.uid,
        sellerDisplayName: user.displayName || user.email || "Unknown",
        sellerPhotoURL: user.photoURL || null,
        createdAt: serverTimestamp(),
      });
      setTitle(""); setPrice(""); setDescription(""); setSelTags([]); setFile(null);
      // reset the pagination and load the first page again
      setCursor(null);
      setHasMore(true);
      setListings([]);
      await loadListingsPaged({ reset: true });
      alert("Listing created!");
    } catch (err: any) {
      alert(`Failed to create listing: ${err.message ?? err}`);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="container">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <h1 className="h1">Campus Marketplace</h1>
        <AuthButton />
      </div>

      {/* Create listing */}
      <form className="section col" onSubmit={handleCreate}>
        {!user && <div className="label">Sign in to create a listing.</div>}
        <div className="row" style={{ gap: 16 }}>
          <div className="col" style={{ flex: 1 }}>
            <label className="label">Title</label>
            <input className="input" value={title} onChange={e => setTitle(e.target.value)} required />
          </div>
          <div className="col" style={{ width: 160 }}>
            <label className="label">Price (USD)</label>
            <input className="input" type="number" min="0" value={price} onChange={e => setPrice(e.target.value)} required />
          </div>
        </div>

        <div className="col">
          <label className="label">Description</label>
          <textarea className="textarea" value={description} onChange={e => setDescription(e.target.value)} required />
        </div>

        <div className="col">
          <label className="label">Tags</label>
          <div className="row">
            {ALL_TAGS.map(t => (
              <button key={t} type="button"
                className={`tag ${selTags.includes(t) ? "active" : ""}`}
                onClick={() => setSelTags(prev => toggle(prev, t))}
              >{t}</button>
            ))}
          </div>
        </div>

        <div className="col">
          <label className="label">Photo (one for now)</label>
          <input className="file" type="file" accept="image/*" onChange={e => setFile(e.target.files?.[0] ?? null)} />
        </div>

        <button className="button" disabled={creating || !user}>
          {creating ? "Creating..." : "Create listing"}
        </button>
      </form>

      {/* Search / My listings filter */}
      <div className="section col">
        <div className="col">
          <label className="label">Search</label>
          <input className="input" placeholder="Search in title/description" value={qText} onChange={e => setQText(e.target.value)} />
        </div>
        <div className="col">
          <label className="label">Filter tags</label>
          <div className="row">
            {ALL_TAGS.map(t => (
              <button key={t} type="button"
                className={`tag ${filterTags.includes(t) ? "active" : ""}`}
                onClick={() => setFilterTags(prev => toggle(prev, t))}
              >{t}</button>
            ))}
          </div>
        </div>
        <div className="row" style={{ alignItems: "center" }}>
          <input type="checkbox" id="showMine"
            checked={showMine}
            onChange={(e) => setShowMine(e.target.checked)}
            disabled={!user}
          />
          <label htmlFor="showMine"> Show only my listings</label>
        </div>
      </div>

      {/* Results */}
      <div className="grid">
  {loading && listings.length === 0 ? (
    <div>Loading…</div>
  ) : filtered.length ? (
    filtered.map(l => (
      <ListingCard key={l.id} listing={l} onOpenChat={() => alert("Chat UI coming next")} />
    ))
  ) : (
    <div className="section">No listings yet.</div>
  )}
</div>

{/* Pagination control */}
  <div style={{ display: "flex", justifyContent: "center", margin: "16px 0" }}>
    <button
      className="button secondary"
      onClick={() => loadListingsPaged()}
      disabled={!hasMore || loading}
    >
      {hasMore ? (loading ? "Loading…" : "Load more") : "No more results"}
    </button>
  </div>
  </div>
  );
}