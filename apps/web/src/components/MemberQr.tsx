"use client";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { issueQrToken, QR_WINDOW_SECONDS } from "@/lib/qr";

/** Rotating QR as the member app would show it (token refreshes every window). */
export function useRotatingToken(gymId: string, memberId: string) {
  const [token, setToken] = useState<string>("");
  const [left, setLeft] = useState(QR_WINDOW_SECONDS);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const t = await issueQrToken(gymId, memberId);
      if (alive) setToken(t);
    };
    refresh();
    const tick = setInterval(() => {
      const s = QR_WINDOW_SECONDS - (Math.floor(Date.now() / 1000) % QR_WINDOW_SECONDS);
      setLeft(s);
      if (s === QR_WINDOW_SECONDS) refresh();
    }, 1000);
    return () => {
      alive = false;
      clearInterval(tick);
    };
  }, [gymId, memberId]);
  return { token, left };
}

export function QrImage({ value, size = 148 }: { value: string; size?: number }) {
  const [src, setSrc] = useState<string>("");
  useEffect(() => {
    if (!value) return;
    QRCode.toDataURL(value, { margin: 0, width: size * 2, color: { dark: "#121a2c", light: "#ffffff" } }).then(setSrc);
  }, [value, size]);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} width={size} height={size} alt="Member check-in QR code" />
  ) : (
    <div className="skeleton" style={{ width: size, height: size }} />
  );
}
