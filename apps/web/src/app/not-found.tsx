import Link from "next/link";

export default function NotFound() {
  return (
    <div className="splash">
      <div className="card card-pad" style={{ textAlign: "center", maxWidth: 380 }}>
        <h1 style={{ fontSize: 22 }}>Page not found</h1>
        <p className="muted">The page you're looking for doesn't exist.</p>
        <Link className="btn btn-primary" href="/">Go to GymFlow</Link>
      </div>
    </div>
  );
}
