"use client";
import { useEffect, useState } from "react";
import { CustomerScreen } from "@/components/pos/CustomerScreen";
import type { PosLineView, PosScreen } from "@/lib/pos/types";

/** DEV ONLY: rings up one more line every 1.5 s (and bumps a quantity now and then), to watch the list follow along. */
export function Growing({ base, pool }: { base: PosScreen; pool: PosLineView[] }) {
  const [n, setN] = useState(1);
  useEffect(() => {
    const t = setInterval(() => setN((x) => (x >= 14 ? 1 : x + 1)), 1500);
    return () => clearInterval(t);
  }, []);
  const lines = Array.from({ length: Math.ceil(n / 2) + (n > 8 ? 2 : 0) }, (_, i) => {
    const l = pool[i % pool.length];
    return { ...l, key: `product-${i}`, quantity: i === 0 ? Math.max(1, n - 8) : 1 };
  });
  const totalCents = lines.reduce((s, l) => s + (l.cents ?? 0) * l.quantity, 0);
  return <CustomerScreen screen={{ ...base, lines, totalCents }} />;
}
