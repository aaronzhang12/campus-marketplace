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

export default function ListingCard({
  listing,
  onOpenChat,
}: { listing: Listing; onOpenChat?: () => void }) {
  const cover = listing.photos?.[0];
  const isOwner = auth.currentUser?.uid && listing.sellerUid === auth.currentUser.uid;

  return (
    <div className="card">
      {cover ? <img src={cover} alt={listing.title} className="thumb" /> : <div className="thumb" />}

      {/* title + price */}
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="title">{listing.title}</div>
        <div className="price">${listing.price}</div>
      </div>

      {/* seller row */}
      <div className="row" style={{ alignItems: "center" }}>
        {listing.sellerPhotoURL ? (
          <img src={listing.sellerPhotoURL} alt="" width={24} height={24}
               style={{ borderRadius: 999, objectFit: "cover" }} />
        ) : (
          <div style={{
            width: 24, height: 24, borderRadius: 999, background: "#e5e7eb"
          }} />
        )}
        <span style={{ fontSize: 13 }}>
          {isOwner ? "Me" : (listing.sellerDisplayName || "Unknown")}
        </span>
      </div>

      {/* description snippet */}
      <p className="desc clamp-3">{listing.description}</p>

      <div className="tags">
        {listing.tags?.map((t) => <span className="tag" key={t}>{t}</span>)}
      </div>

      <div className="row">
        <button className="button secondary" onClick={onOpenChat}>Message Seller</button>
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