import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s · Admin · Coastline Prints" },
  robots: { index: false, follow: false },
  // Its own home-screen app, so it opens the admin and not the shop.
  manifest: "/admin/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Admin", statusBarStyle: "black-translucent" },
};

export default function AdminRoot({ children }: { children: React.ReactNode }) {
  return children;
}
