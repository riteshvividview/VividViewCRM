"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { NotificationSettings } from "@/modules/notifications/components/notification-settings";
import { ProfileTab } from "./_components/profile-tab";
import { PreferencesTab } from "./_components/preferences-tab";
import { SecurityTab } from "./_components/security-tab";
import { cn } from "@/lib/utils";
import { IdCardTab, useIdCard } from "./_components/id-card-tab";

const TABS = [
  { id: "profile", label: "My profile" },
  { id: "preferences", label: "Preferences" },
  { id: "notifications", label: "Notifications" },
  { id: "security", label: "Security" },
  { id: "id-card", label: "Digital ID card" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const isTab = (v: string | null): v is Tab => TABS.some((t) => t.id === v);

function ProfileSettings() {
  const search = useSearchParams();
  const initial = search.get("tab");
  const [tab, setTab] = useState<Tab>(isTab(initial) ? initial : "profile");
  const idCard = useIdCard();
  const tabs = TABS.filter((t) => t.id !== "id-card" || idCard.available || idCard.pending);

  // Keep the open tab in the address, so a link or a refresh lands on the same one.
  useEffect(() => {
    window.history.replaceState(null, "", `${window.location.pathname}?tab=${tab}`);
  }, [tab]);

  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Profile settings</h1>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-b sm:mt-5 sm:flex-nowrap sm:gap-6 sm:overflow-x-auto">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)}
            className={cn("-mb-px shrink-0 border-b-2 pb-2 text-[13px] font-medium transition-colors sm:pb-3 sm:text-sm",
              tab === t.id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="pt-5 sm:pt-7">
        {tab === "profile" && <ProfileTab />}
        {tab === "preferences" && <PreferencesTab />}
        {tab === "notifications" && <div className="max-w-3xl"><NotificationSettings /></div>}
        {tab === "security" && <SecurityTab />}
        {tab === "id-card" && <IdCardTab state={idCard} />}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <ProfileSettings />
    </Suspense>
  );
}
