"use client";

import { useEffect, useMemo, useState } from "react";
import { auth, db } from "@/lib/firebase";
import {
  addDoc,
  Timestamp,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  serverTimestamp,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import Link from "next/link";

type Conversation = {
  id: string;
  listingId: string;
  listingTitle: string;
  listingCover?: string | null;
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

function formatTime(ts?: Timestamp | null) {
  if (!ts?.toDate) return "";
  return ts.toDate().toLocaleString();
}

export default function ChatsPage() {
  const [user, setUser] = useState(auth.currentUser);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, setUser);
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user) {
      setConversations([]);
      return;
    }
    const q = query(collection(db, "conversations"), where("participantIds", "array-contains", user.uid));
    const unsub = onSnapshot(q, (snap) => {
      const next: Conversation[] = snap.docs
        .map((d) => {
          const v = d.data() as any;
          return {
            id: d.id,
            listingId: v.listingId,
            listingTitle: v.listingTitle,
            listingCover: v.listingCover ?? null,
            lastMessage: v.lastMessage ?? "",
            lastSenderId: v.lastSenderId ?? null,
            updatedAt: v.updatedAt ?? null,
          };
        })
        .filter((c) => (c.lastMessage ?? "").trim().length > 0);
      next.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
      setConversations(next);
    });
    return () => unsub();
  }, [user]);

  useEffect(() => {
    if (!activeId || !user) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, "conversations", activeId, "messages"),
      orderBy("createdAt", "asc")
    );
    const unsub = onSnapshot(q, (snap) => {
      const msgs: ChatMessage[] = snap.docs.map((d) => {
        const v = d.data() as any;
        return { id: d.id, text: v.text ?? "", senderId: v.senderId, createdAt: v.createdAt ?? null };
      });
      setMessages(msgs);
    });
    return () => unsub();
  }, [activeId, user]);

  const active = useMemo(() => conversations.find((c) => c.id === activeId) || null, [conversations, activeId]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !active) return;
    const text = chatInput.trim();
    if (!text) return;
    setSending(true);
    try {
      await addDoc(collection(db, "conversations", active.id, "messages"), {
        text,
        senderId: user.uid,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, "conversations", active.id), {
        lastMessage: text,
        lastSenderId: user.uid,
        updatedAt: serverTimestamp(),
      });
      setChatInput("");
    } catch (err) {
      console.error("send on chats page failed", err);
      alert("Couldn't send message right now.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="page-shell">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <div>
          <div className="label">Inbox</div>
          <h1 className="h1">All chats</h1>
          <p className="muted">View every conversation, preview the item, and open full history.</p>
        </div>
        <Link href="/" className="button secondary">Back to listings</Link>
      </div>

      {!user ? (
        <div className="section">Sign in to see your conversations.</div>
      ) : (
        <div className="chat-page-grid">
          <div className="chat-inbox section">
            {conversations.map((c) => (
              <div
                key={c.id}
                className={`chat-list-item ${activeId === c.id ? "active" : ""}`}
                onClick={() => setActiveId(c.id)}
              >
                {c.listingCover ? (
                  <img src={c.listingCover} alt={c.listingTitle} className="chat-cover" />
                ) : (
                  <div className="chat-cover empty" />
                )}
                <div className="chat-meta">
                  <div className="title">{c.listingTitle}</div>
                  <div className="chat-preview-text">
                    {c.lastMessage ? `${c.lastSenderId === user.uid ? "You: " : ""}${c.lastMessage}` : "No messages yet"}
                  </div>
                </div>
                <div className="chat-time">{formatTime(c.updatedAt)}</div>
              </div>
            ))}
            {conversations.length === 0 && <div className="muted">No conversations yet.</div>}
          </div>

          <div className="chat-thread section" style={{ minHeight: 460 }}>
            {active ? (
              <>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div className="label">Chatting about</div>
                    <div className="title">{active.listingTitle}</div>
                  </div>
                  <button
                    className="pill ghost"
                    onClick={async () => {
                      setActiveId(null);
                      if (active.updatedAt) {
                        await updateDoc(doc(db, "conversations", active.id), { updatedAt: active.updatedAt });
                      }
                    }}
                    style={{ whiteSpace: "nowrap" }}
                  >
                    Close thread
                  </button>
                </div>
                <div className="message-scroll">
                  {messages.map((m) => (
                    <div key={m.id} className={`message-row ${m.senderId === user.uid ? "me" : ""}`}>
                      <div className={`bubble ${m.senderId === user.uid ? "me" : ""}`}>
                        <div>{m.text}</div>
                        <div className="bubble-meta">{formatTime(m.createdAt)}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <form className="chat-input-row" onSubmit={handleSend}>
                  <input
                    className="input"
                    placeholder="Write a message"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                  />
                  <button className="button" disabled={sending || !chatInput.trim()}>
                    {sending ? "Sending…" : "Send"}
                  </button>
                </form>
              </>
            ) : (
              <div className="muted">Select a conversation to view messages.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
