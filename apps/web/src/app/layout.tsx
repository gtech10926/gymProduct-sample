import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "GymFlow — Gym management by G-TECH", template: "%s · GymFlow" },
  description: "Members, memberships, renewals, payments, attendance and automatic expiry reminders for gyms.",
};

export const viewport: Viewport = { themeColor: "#0d1222", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
