"use client";

import { useEffect, useRef, useState } from "react";
import { thisWeek, toISODate, todayISO } from "../dates";

/** Today in India (YYYY-MM-DD). Changes by itself at midnight, also after the computer slept. */
export function useToday(): string {
  const [today, setToday] = useState(todayISO);
  useEffect(() => {
    const check = () => setToday(todayISO());
    check();
    const t = setInterval(check, 20_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", check); };
  }, []);
  return today;
}

/** The week a calendar shows. Someone looking at the current week moves along when a new week starts. */
export function useWeek() {
  const today = useToday();
  const [weekStart, setWeekStart] = useState(thisWeek);
  const current = useRef(toISODate(weekStart));
  useEffect(() => {
    const was = current.current, now = thisWeek();
    current.current = toISODate(now);
    if (was !== current.current) setWeekStart((w) => (toISODate(w) === was ? now : w));
  }, [today]);
  return { today, weekStart, setWeekStart };
}
