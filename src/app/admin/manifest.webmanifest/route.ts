import { tabletManifest } from "@/lib/tablet-manifest";

export const dynamic = "force-static";

/** "Add to Home Screen" on any admin page makes the Coastline Admin app (iPhones only allow notifications for those). */
export function GET() {
  return tabletManifest("/admin", "Coastline Admin", "Admin");
}
