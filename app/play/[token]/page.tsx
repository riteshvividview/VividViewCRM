import { cookies } from "next/headers";
import type { Metadata } from "next";
import { adminClient } from "@/app/api/tasks/_lib/helpers";
import { GUEST_COOKIE, openGuestLink, readGuest } from "@/lib/game/guest";
import { GuestGame, GuestJoin } from "@/components/game/guest-game";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Draw and Guess", robots: { index: false, follow: false } };

/** The guest link: a name, then the game. Nothing else of the app is reachable from here. */
export default async function GuestPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await openGuestLink(adminClient(), token);
  if (!link) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6 text-center">
        <div><h1 className="text-lg font-semibold">This link isn&apos;t working right now</h1><p className="text-sm text-muted-foreground">Ask the person who sent it.</p></div>
      </main>
    );
  }
  const guest = readGuest((await cookies()).get(GUEST_COOKIE)?.value, token);
  return guest ? <GuestGame token={token} workspace={link.workspace} guest={guest} /> : <GuestJoin token={token} />;
}
