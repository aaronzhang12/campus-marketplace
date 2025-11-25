"use client";

import { useEffect, useMemo, useState } from "react";
import { db, storage, auth } from "@/lib/firebase";
import {
  DocumentSnapshot,
  Timestamp,
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import ListingCard from "@/components/ListingCard";
import AuthButton from "@/components/AuthButton";
import { onAuthStateChanged, User } from "firebase/auth";
import Link from "next/link";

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

type Conversation = {
  id: string;
  listingId: string;
  listingTitle: string;
  listingCover?: string | null;
  sellerUid: string;
  buyerUid?: string | null;
  participantIds: string[];
  lastMessage?: string;
  lastSenderId?: string | null;
  updatedAt?: Timestamp | null;
};

type ChatMessage = {
  id: string;
  text: string;
  senderId: string;
  createdAt?: Timestamp | null;
};

const ALL_TAGS = ["furniture", "electronics", "books", "clothing", "kitchen", "other"];
const PAGE_SIZE = 10;

function conversationKey(listingId: string, a: string, b: string) {
  return `${listingId}__${[a, b].sort().join("__")}`;
}

function formatTime(ts?: Timestamp | null) {
  if (!ts?.toDate) return "";
  return ts.toDate().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function Home() {
  const [user, setUser] = useState<User | null>(auth.currentUser);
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

  // chat
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [chatMessagesMap, setChatMessagesMap] = useState<Record<string, ChatMessage[]>>({});
  const [chatInputs, setChatInputs] = useState<Record<string, string>>({});
  const [floatingChats, setFloatingChats] = useState<
    { id: string; listingId: string; listingTitle: string; listingCover?: string | null; sellerUid?: string | null; minimized: boolean; x?: number; y?: number }[]
  >([]);
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<{ text: string; type?: "error" | "success" } | null>(null);
  const [userProfiles, setUserProfiles] = useState<Record<string, { displayName?: string; photoURL?: string }>>({});

  function pushToast(text: string, type?: "error" | "success") {
    setToast({ text, type });
    setTimeout(() => setToast(null), 2800);
  }

  function handleDragStart(id: string, e: React.MouseEvent<HTMLDivElement>) {
    const card = (e.currentTarget as HTMLElement).parentElement as HTMLElement | null;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    function move(ev: MouseEvent) {
      setFloatingChats((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, x: ev.clientX - offsetX, y: ev.clientY - offsetY }
            : p
        )
      );
    }
    function up() {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    }
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }

  // load listings with pagination and server filters
  async function loadListingsPaged(opts: { reset?: boolean } = {}) {
    const { reset } = opts;
    setLoading(true);

    try {
      const base = collection(db, "listings");
      const constraints: any[] = [];

      if (showMine && user) constraints.push(where("sellerUid", "==", user.uid));
      if (filterTags.length) constraints.push(where("tags", "array-contains-any", filterTags));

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

      try {
        // fallback: drop orderBy so Firestore won't require an index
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

        batch.sort((a, b) => 0);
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

  // react to auth changes and refresh listings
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
      setActiveConversationId(null);
      setChatMessages([]);
      loadListingsPaged({ reset: true });
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showMine, filterTags]);

  // client-side filter (text + tags)
  const filtered = useMemo(() => {
    if (!qText.trim()) return listings;
    const s = qText.toLowerCase();
    return listings.filter(
      (r) => r.title.toLowerCase().includes(s) || r.description.toLowerCase().includes(s)
    );
  }, [listings, qText]);

  // live conversations for current user
  useEffect(() => {
    if (!user) {
      setConversations([]);
      setActiveConversationId(null);
      return;
    }
    const q = query(collection(db, "conversations"), where("participantIds", "array-contains", user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const next: Conversation[] = snap.docs
          .map((d) => {
            const v = d.data() as any;
            return {
              id: d.id,
              listingId: v.listingId,
              listingTitle: v.listingTitle,
              listingCover: v.listingCover ?? null,
              participantIds: v.participantIds ?? [],
              sellerUid: v.sellerUid,
              buyerUid: v.buyerUid ?? null,
              lastMessage: v.lastMessage ?? "",
              lastSenderId: v.lastSenderId ?? null,
              updatedAt: v.updatedAt ?? null,
            };
          })
          .filter((c) => (c.lastMessage ?? "").trim().length > 0);
        next.sort(
          (a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0)
        );
        setConversations(next);
      },
      (err) => console.error("conversation listener failed:", err)
    );
    return () => unsub();
  }, [user]);

  // live messages for active chat
  useEffect(() => {
    if (!user) {
      setChatMessagesMap({});
      return;
    }
    const ids = new Set<string>();
    if (activeConversationId) ids.add(activeConversationId);
    floatingChats.forEach((f) => ids.add(f.id));
    if (ids.size === 0) return;

    const unsubs = Array.from(ids).map((id) => {
      const q = query(
        collection(db, "conversations", id, "messages"),
        orderBy("createdAt", "asc"),
        limit(200)
      );
      return onSnapshot(
        q,
        (snap) => {
          const msgs: ChatMessage[] = snap.docs.map((d) => {
            const v = d.data() as any;
            return { id: d.id, text: v.text ?? "", senderId: v.senderId, createdAt: v.createdAt ?? null };
          });
          setChatMessagesMap((prev) => ({ ...prev, [id]: msgs }));
        },
        (err) => console.error("message listener failed:", err)
      );
    });
    return () => unsubs.forEach((u) => u());
  }, [activeConversationId, floatingChats, user]);

  function toggle(arr: string[], value: string) {
    return arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      pushToast("Please sign in first.", "error");
      return;
    }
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
      setTitle("");
      setPrice("");
      setDescription("");
      setSelTags([]);
      setFile(null);
      setCursor(null);
      setHasMore(true);
      setListings([]);
      await loadListingsPaged({ reset: true });
      pushToast("Listing created", "success");
    } catch (err: any) {
      console.error(err);
      pushToast("Failed to create listing", "error");
    } finally {
      setCreating(false);
    }
  }

  async function openConversation(listing: Listing) {
    if (!user) {
      pushToast("Sign in to chat with sellers.", "error");
      return;
    }
    if (!listing.sellerUid) {
      pushToast("Seller info missing for this listing.", "error");
      return;
    }
    if (listing.sellerUid === user.uid) {
      pushToast("You can't chat with yourself on your own listing.", "error");
      return;
    }
    const id = conversationKey(listing.id, user.uid, listing.sellerUid);
    try {
      const refConv = doc(db, "conversations", id);
      const snap = await getDoc(refConv);
      if (snap.exists()) {
        const v = snap.data() as any;
        // If listing info changed, refresh metadata
        await updateDoc(refConv, {
          listingTitle: listing.title,
          listingCover: listing.photos?.[0] ?? v.listingCover ?? null,
          updatedAt: serverTimestamp(),
        });
      }
      setActiveConversationId(id);
      setFloatingChats((prev) => {
        if (prev.find((p) => p.id === id)) return prev;
        return [
          ...prev,
          {
            id,
            listingId: listing.id,
            listingTitle: listing.title,
            listingCover: listing.photos?.[0] ?? null,
            sellerUid: listing.sellerUid,
            minimized: false,
          },
        ].slice(-3); // cap open windows
      });
    } catch (err) {
      console.error("openConversation failed", err);
      const msg = (err as any)?.message || "Couldn't open chat. Please refresh and try again.";
      pushToast(msg, "error");
    }
  }

  async function handleSendMessage(e: React.FormEvent, conversationId?: string) {
    e.preventDefault();
    const targetId = conversationId ?? activeConversationId;
    if (!user || !targetId) return;
    const text = (chatInputs[targetId] ?? "").trim();
    if (!text) return;
    setSending(true);
    try {
      const floatMeta = floatingChats.find((f) => f.id === targetId);
      const convoMeta = conversations.find((c) => c.id === targetId);
      const meta = floatMeta
        ? floatMeta
        : convoMeta
        ? {
            listingId: convoMeta.listingId,
            listingTitle: convoMeta.listingTitle,
            listingCover: convoMeta.listingCover ?? null,
            sellerUid: convoMeta.sellerUid,
          }
        : null;
      const ref = doc(db, "conversations", targetId);
      const existing = await getDoc(ref);
      if (!existing.exists()) {
        if (!meta?.listingId || !meta?.sellerUid) {
          throw new Error("Missing listing metadata for new conversation.");
        }
        await setDoc(ref, {
          listingId: meta.listingId,
          listingTitle: meta.listingTitle,
          listingCover: meta.listingCover ?? null,
          participantIds: [meta.sellerUid, user.uid],
          sellerUid: meta.sellerUid,
          buyerUid: user.uid,
          lastMessage: text,
          lastSenderId: user.uid,
          updatedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        });
      } else {
        await updateDoc(ref, {
          lastMessage: text,
          lastSenderId: user.uid,
          updatedAt: serverTimestamp(),
        });
      }
      await addDoc(collection(db, "conversations", targetId, "messages"), {
        text,
        senderId: user.uid,
        createdAt: serverTimestamp(),
      });
      setChatInputs((prev) => ({ ...prev, [targetId]: "" }));
    } catch (err) {
      console.error("send message failed", err);
      alert("Couldn't send message right now.");
    } finally {
      setSending(false);
    }
  }

  const listingChatPreview = useMemo(() => {
    const map: Record<string, { text?: string; fromMe?: boolean; updatedAt?: number }> = {};
    conversations.forEach((c) => {
      if (!c.listingId) return;
      const score = c.updatedAt?.toMillis?.() ?? 0;
      const existing = map[c.listingId];
      if (!existing || score > (existing.updatedAt ?? 0)) {
        map[c.listingId] = {
          text: c.lastMessage,
          fromMe: c.lastSenderId === user?.uid,
          updatedAt: score,
        };
      }
    });
    return map;
  }, [conversations, user]);

  const stats = useMemo(
    () => ({
      total: listings.length,
      mine: listings.filter((l) => l.sellerUid === user?.uid).length,
    }),
    [listings, user]
  );

  // initial load safeguard
  useEffect(() => {
    loadListingsPaged({ reset: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // fetch missing seller profile photos for cards
  useEffect(() => {
    const uids = Array.from(
      new Set(
        listings
          .map((l) => l.sellerUid)
          .filter((u): u is string => !!u && !userProfiles[u])
      )
    );
    if (!uids.length) return;

    (async () => {
      const entries = await Promise.all(
        uids.map(async (uid) => {
          try {
            const snap = await getDoc(doc(db, "users", uid));
            if (snap.exists()) {
              const d = snap.data() as any;
              return [uid, { displayName: d.displayName ?? "", photoURL: d.photoURL ?? "" }] as const;
            }
          } catch (err) {
            console.error("failed to fetch profile", uid, err);
          }
          return [uid, { displayName: "", photoURL: "" }] as const;
        })
      );
      setUserProfiles((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
    })();
  }, [listings, userProfiles]);

  return (
    <div className="page-shell">
      <header className="hero section">
        <div className="hero-copy">
          <h1 className="h1">Campus Marketplace</h1>
          <p className="muted">
            Post items, filter by tags, and message buyers or sellers without leaving the page.
          </p>
          <div className="row hero-actions">
            <button
              className="button"
              onClick={() =>
                document.getElementById("create-listing")?.scrollIntoView({ behavior: "smooth" })
              }
            >
              List something
            </button>
            <button className="button secondary" onClick={() => setShowMine((v) => !v)}>
              {showMine ? "View all items" : "View my items"}
            </button>
          </div>
          <div className="row stats">
            <div className="stat-pill">
              <div className="label">Active results</div>
              <div className="stat-value">{stats.total}</div>
            </div>
            <div className="stat-pill">
              <div className="label">Mine</div>
              <div className="stat-value">{stats.mine}</div>
            </div>
          </div>
        </div>
        <div className="hero-card">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div className="label">Status</div>
              <div className="stat-value">
                {user ? `Signed in as ${user.displayName || user.email}` : "Browsing as guest"}
              </div>
            </div>
            <AuthButton />
          </div>
        </div>
      </header>

      <div className="page-grid">
        <div className="main-col">
          <form id="create-listing" className="section col" onSubmit={handleCreate}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <div className="label">Create a listing</div>
              {!user && <div className="pill warn">Sign in to post</div>}
            </div>
            <div className="row" style={{ gap: 16 }}>
              <div className="col" style={{ flex: 1 }}>
                <label className="label">Title</label>
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
              </div>
              <div className="col" style={{ width: 180 }}>
                <label className="label">Price (USD)</label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="col">
              <label className="label">Description</label>
              <textarea
                className="textarea"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>

            <div className="col">
              <label className="label">Tags</label>
              <div className="row">
                {ALL_TAGS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`tag ${selTags.includes(t) ? "active" : ""}`}
                    onClick={() => setSelTags((prev) => toggle(prev, t))}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="col">
              <label className="label">Photo (one for now)</label>
              <input
                className="file"
                type="file"
                accept="image/*"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>

            <button className="button" disabled={creating || !user}>
              {creating ? "Creating..." : "Create listing"}
            </button>
          </form>

          <div className="section col">
            <div className="col">
              <label className="label">Search</label>
              <input
                className="input"
                placeholder="Search in title/description"
                value={qText}
                onChange={(e) => setQText(e.target.value)}
              />
            </div>
            <div className="col">
              <label className="label">Filter tags</label>
              <div className="row">
                {ALL_TAGS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`tag ${filterTags.includes(t) ? "active" : ""}`}
                    onClick={() => setFilterTags((prev) => toggle(prev, t))}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div className="row" style={{ alignItems: "center" }}>
              <input
                type="checkbox"
                id="showMine"
                checked={showMine}
                onChange={(e) => setShowMine(e.target.checked)}
                disabled={!user}
              />
              <label htmlFor="showMine"> Show only my listings</label>
            </div>
          </div>

          <div className="section">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div className="label">Browse listings</div>
                <div className="muted">{filtered.length} results</div>
              </div>
              <div className="row" style={{ alignItems: "center" }}>
                <button className="pill ghost" onClick={() => loadListingsPaged({ reset: true })} disabled={loading}>
                  Refresh
                </button>
                <Link className="pill ghost" href="/chats">All chats</Link>
              </div>
            </div>
            <div className="grid">
              {loading && listings.length === 0 ? (
                <div>Loading…</div>
              ) : filtered.length ? (
                filtered.map((l) => {
                  const profile = l.sellerUid ? userProfiles[l.sellerUid] : undefined;
                  return (
                  <ListingCard
                    key={l.id}
                    listing={{
                      ...l,
                      sellerDisplayName: l.sellerDisplayName || profile?.displayName || l.sellerUid || "Unknown",
                      sellerPhotoURL: l.sellerPhotoURL || profile?.photoURL || undefined,
                    }}
                    chatPreview={listingChatPreview[l.id]}
                    onOpenChat={() => openConversation(l)}
                  />
                  );
                })
              ) : (
                <div className="section muted">No listings yet.</div>
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "center", margin: "16px 0" }}>
              <button className="button secondary" onClick={() => loadListingsPaged()} disabled={!hasMore || loading}>
                {hasMore ? (loading ? "Loading…" : "Load more") : "No more results"}
              </button>
            </div>
          </div>
        </div>

      </div>

      {toast && (
        <div className={`toast ${toast.type ?? ""}`}>
          {toast.text}
        </div>
      )}

      {/* Floating chat windows */}
      {floatingChats.map((c, idx) => {
        const thread = conversations.find((conv) => conv.id === c.id);
        const msgs = chatMessagesMap[c.id] || [];
        return (
          <div
            key={c.id}
            className={`floating-chat ${c.minimized ? "minimized" : ""}`}
            style={{
              right: c.x == null ? 16 + idx * 20 : undefined,
              bottom: c.y == null ? 16 + idx * 12 : undefined,
              left: c.x ?? undefined,
              top: c.y ?? undefined,
            }}
          >
            <div className="floating-header" onMouseDown={(e) => handleDragStart(c.id, e)}>
              <div className="title">{thread?.listingTitle || c.listingTitle}</div>
              <div className="row" style={{ gap: 6 }}>
                <button
                  className="pill ghost"
                  onClick={() =>
                    setFloatingChats((prev) =>
                      prev.map((p) => (p.id === c.id ? { ...p, minimized: !p.minimized } : p))
                    )
                  }
                >
                  {c.minimized ? "Open" : "Minimize"}
                </button>
                <button
                  className="pill ghost"
                    onClick={() => {
                      setFloatingChats((prev) => prev.filter((p) => p.id !== c.id));
                      if (activeConversationId === c.id) {
                        setActiveConversationId(null);
                      }
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>
            {!c.minimized && (
              <>
                <div className="message-scroll tall">
                  {msgs.map((m) => (
                    <div key={m.id} className={`message-row ${m.senderId === user?.uid ? "me" : ""}`}>
                      <div className={`bubble ${m.senderId === user?.uid ? "me" : ""}`}>
                        <div>{m.text}</div>
                        <div className="bubble-meta">{formatTime(m.createdAt)}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <form className="chat-input-row" onSubmit={(e) => handleSendMessage(e, c.id)}>
                  <input
                    className="input"
                    placeholder="Write a message"
                    value={chatInputs[c.id] ?? ""}
                    onChange={(e) =>
                      setChatInputs((prev) => ({
                        ...prev,
                        [c.id]: e.target.value,
                      }))
                    }
                    onFocus={() => setActiveConversationId(c.id)}
                  />
                  <button
                    className="button"
                    disabled={sending || !(chatInputs[c.id]?.trim?.())}
                  >
                    {sending ? "Sending…" : "Send"}
                  </button>
                </form>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
