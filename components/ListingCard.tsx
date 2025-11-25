"use client";
import { auth, db } from "@/lib/firebase";
import { deleteDoc, doc } from "firebase/firestore";

type Listing = {
  id: string;
  title: string;
  price: number;
  description: string;
  tags: string[];
  photos: string[];
  sellerUid?: string | null;
  sellerDisplayName?: string | null;
  sellerPhotoURL?: string | null;
};

type ChatPreview = {
  text?: string;
  fromMe?: boolean;
  updatedAt?: number;
};

export default function ListingCard({
  listing,
  onOpenChat,
  chatPreview,
}: { listing: Listing; onOpenChat?: () => void; chatPreview?: ChatPreview }) {
  const cover = listing.photos?.[0];
  const isOwner = auth.currentUser?.uid && listing.sellerUid === auth.currentUser.uid;

  return (
    <div className="card listing-card">
      <div className="thumb-shell">
        {cover ? <img src={cover} alt={listing.title} className="thumb" /> : <div className="thumb" />}
        <div className="price-badge">${listing.price}</div>
      </div>

      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <div className="title">{listing.title}</div>
        {isOwner && <div className="pill neutral">Mine</div>}
      </div>

      <div className="row" style={{ alignItems: "center" }}>
        {listing.sellerPhotoURL ? (
          <img
            src={listing.sellerPhotoURL}
            alt=""
            width={28}
            height={28}
            style={{ borderRadius: 999, objectFit: "cover" }}
          />
        ) : (
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 999,
              background: "#e5e7eb",
            }}
          />
        )}
        <span style={{ fontSize: 13 }}>{isOwner ? "You" : listing.sellerDisplayName || "Unknown"}</span>
      </div>

      <p className="desc clamp-3 listing-desc">{listing.description}</p>

      <div className="tags listing-tags">
        {listing.tags?.map((t) => (
          <span className="tag" key={t}>
            {t}
          </span>
        ))}
      </div>

      {chatPreview && chatPreview.text && (
        <div className="chat-preview-card">
          <div className="chat-dot" />
          <div>
            <div className="label">Recent chat</div>
            <div className="chat-preview-text">
              {chatPreview.fromMe ? "You: " : ""}
              {chatPreview.text}
            </div>
          </div>
        </div>
      )}

      <div className="row card-actions">
        <button className="button" onClick={onOpenChat}>
          Open chat
        </button>
        {isOwner && (
          <button
            className="button secondary"
            onClick={async () => {
              if (!confirm("Delete this listing?")) return;
              await deleteDoc(doc(db, "listings", listing.id));
              location.reload();
            }}
          >
            Delete
          </button>
        )}
      </div>
    </div>
  );
}
