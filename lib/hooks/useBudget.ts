"use client";

import { requestAlertCheck } from "@/lib/requestAlertCheck";

import { editablePeriod, monthReadGate, parseBudgetDraft } from "@/lib/reliability/finance12";
import { getCurrentMonthKey } from "@/lib/budgetCalculations";
import { db } from "@/lib/firebaseClient";
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AuthUser, BudgetLine, BudgetLines } from "../types/types";

function toValues(lines: BudgetLines): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [id, line] of Object.entries(lines)) values[id] = String(line.planned ?? 0);
  return values;
}

const AUTOSAVE_DEBOUNCE_MS = 800;

export type SaveStatus = "idle" | "saving" | "saved" | "error";

// Lines edited locally but not yet confirmed saved, by month.
type PendingLines = Record<string, BudgetLines>;

export function useBudget(user: AuthUser | null, authLoading: boolean, initialMonthKey?: string) {
  const [selectedMonthKey, setMonthKeyState] = useState<string>(initialMonthKey ?? getCurrentMonthKey());

  const [budgetValues, setBudgetValues] = useState<Record<string, string>>({});
  const [budgetLines, setBudgetLines] = useState<BudgetLines>({});
  const [view, setView] = useState<{ owner: string; period: string; ready: boolean } | null>(null);
  const [gate] = useState(monthReadGate);
  const ready = editablePeriod(user?.uid ?? "", selectedMonthKey, view);
  const failed = !!view && !view.ready && view.period === selectedMonthKey && view.owner === user?.uid;
  const budgetLoading = authLoading || (!!user && !ready && !failed);
  const [inputIssue, setInputIssue] = useState<string | null>(null);
  const error = failed ? "Budget unavailable. Reload to try again." : inputIssue;
  const unfinished = useRef<{ month: string; id: string; restore: string | undefined } | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  // Edits waiting for the debounce, and edits being written. A snapshot from
  // another tab never replaces either, so unsaved local edits survive.
  const received = useRef<BudgetLines>({});
  const pendingRef = useRef<PendingLines>({});
  const inFlightRef = useRef<PendingLines>({});
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setSelectedMonthKey = useCallback((monthKey: string) => {
    if (monthKey === selectedMonthKey) return;
    unfinished.current = null;
    setInputIssue(null);
    setView(null);
    setMonthKeyState(monthKey);
    setSaveStatus("idle");
  }, [selectedMonthKey]);

  useEffect(() => {
    pendingRef.current = {};
    inFlightRef.current = {};
    unfinished.current = null;
  }, [user?.uid]);

  // Live view of the selected month, with unsaved local edits laid on top.
  useEffect(() => {
    if (authLoading) return;

    if (!user) return;
    const monthKey = selectedMonthKey;
    const owner = user.uid;
    const currentRead = gate.begin(owner, monthKey);
    const unsubscribe = onSnapshot(
      doc(db, "users", user.uid, "budgets", monthKey),
      (snapshot) => {
        if (!currentRead()) return;
        const server = (snapshot.exists() ? snapshot.data().lines ?? {} : {}) as BudgetLines;
        received.current = server;
        const lines: BudgetLines = {
          ...server,
          ...(inFlightRef.current[monthKey] ?? {}),
          ...(pendingRef.current[monthKey] ?? {}),
        };
        setBudgetLines(lines);
        const draft = unfinished.current;
        setBudgetValues((values) => {
          const incoming = toValues(lines);
          if (draft?.month === monthKey && draft.id in values) incoming[draft.id] = values[draft.id];
          return incoming;
        });
        setView({ owner, period: monthKey, ready: true });
      },
      (err) => {
        if (!currentRead()) return;
        console.error(err);
        setView({ owner, period: monthKey, ready: false });
      }
    );
    return () => { gate.reset(); unsubscribe(); };
  }, [authLoading, user, selectedMonthKey, gate]);

  // Writes every pending line as its own merged field, so other lines (and
  // edits from another tab) are never overwritten.
  const flushSave = useCallback(async () => {
    const draft = unfinished.current;
    if (draft && draft.month === selectedMonthKey) {
      unfinished.current = null;
      setBudgetValues((values) => {
        const restored = { ...values };
        if (draft.restore === undefined) delete restored[draft.id];
        else restored[draft.id] = draft.restore;
        return restored;
      });
      setInputIssue("Invalid amount was not saved. Use 0 to clear a line.");
    }
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!user) return;

    const batch = pendingRef.current;
    if (Object.keys(batch).length === 0) return;
    pendingRef.current = {};
    for (const [monthKey, lines] of Object.entries(batch)) {
      inFlightRef.current[monthKey] = { ...(inFlightRef.current[monthKey] ?? {}), ...lines };
    }

    setSaveStatus("saving");
    try {
      await Promise.all(
        Object.entries(batch).map(([monthKey, lines]) =>
          setDoc(
            doc(db, "users", user.uid, "budgets", monthKey),
            { monthKey, currency: "USD", lines, updatedAt: serverTimestamp() },
            { merge: true }
          )
        )
      );
      requestAlertCheck(user.uid);
      setSaveStatus(Object.keys(pendingRef.current).length > 0 ? "saving" : "saved");
    } catch (err) {
      console.error(err);
      // Put failed lines back unless they were edited again meanwhile.
      for (const [monthKey, lines] of Object.entries(batch)) {
        for (const [id, row] of Object.entries(lines)) {
          if (inFlightRef.current[monthKey]?.[id] !== row || pendingRef.current[monthKey]?.[id]) continue;
          pendingRef.current[monthKey] = { ...(pendingRef.current[monthKey] ?? {}), [id]: row };
        }
      }
      setSaveStatus("error");
    } finally {
      for (const [monthKey, lines] of Object.entries(batch)) {
        const inFlight = inFlightRef.current[monthKey] ?? {};
        for (const id of Object.keys(lines)) {
          if (inFlight[id] === lines[id]) delete inFlight[id];
        }
        if (Object.keys(inFlight).length === 0) delete inFlightRef.current[monthKey];
      }
    }
  }, [user, selectedMonthKey]);

  const scheduleSave = useCallback(() => {
    setSaveStatus("saving");
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void flushSave();
    }, AUTOSAVE_DEBOUNCE_MS);
  }, [flushSave]);

  // Flush pending edits on month change, unmount, or tab close.
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) void flushSave();
    };
  }, [selectedMonthKey, flushSave]);

  useEffect(() => {
    function handleBeforeUnload() {
      if (saveTimerRef.current) void flushSave();
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [flushSave]);

  // Updates local state immediately and schedules a debounced save of this line.
  const setBudgetValue = useCallback(
    (lineId: string, nextValue: string, lineType: BudgetLine["lineType"], categoryId: string) => {
      const parsed = parseBudgetDraft(nextValue);
      if (!ready) return;
      if (!parsed.ok) {
        // Permit empty input and a trailing decimal while editing. The existing
        // blur callback reverts an unfinished number instead of writing zero.
        const waiting = pendingRef.current[selectedMonthKey];
        if (waiting) {
          delete waiting[lineId];
          if (Object.keys(waiting).length === 0) delete pendingRef.current[selectedMonthKey];
        }
        if (saveTimerRef.current && !Object.keys(pendingRef.current).length) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        const previous = inFlightRef.current[selectedMonthKey]?.[lineId] ?? received.current[lineId];
        setBudgetLines((cur) => {
          const next = { ...cur };
          if (previous) next[lineId] = previous;
          else delete next[lineId];
          return next;
        });
        unfinished.current = { month: selectedMonthKey, id: lineId, restore: previous ? String(previous.planned) : undefined };
        setBudgetValues((values) => ({ ...values, [lineId]: nextValue }));
        setSaveStatus("idle");
        return;
      }
      unfinished.current = null;
      setInputIssue(null);
      const line: BudgetLine = { id: lineId, lineType, categoryId, planned: parsed.cents / 100 };
      const monthKey = selectedMonthKey;
      pendingRef.current[monthKey] = { ...(pendingRef.current[monthKey] ?? {}), [lineId]: line };

      setBudgetValues((cur) => ({ ...cur, [lineId]: nextValue }));
      setBudgetLines((cur) => ({ ...cur, [lineId]: line }));
      scheduleSave();
    },
    [selectedMonthKey, scheduleSave, ready]
  );

  /** Sets many lines at once (Copy last month, Fill from estimates), saved like typed edits. */
  const setBudgetLinesBulk = useCallback(
    (lines: readonly BudgetLine[]) => {
      if (!ready || lines.length === 0) return;
      unfinished.current = null;
      setInputIssue(null);
      const monthKey = selectedMonthKey;
      const next: BudgetLines = {};
      for (const line of lines) next[line.id] = line;
      pendingRef.current[monthKey] = { ...(pendingRef.current[monthKey] ?? {}), ...next };

      setBudgetValues((cur) => {
        const values = { ...cur };
        for (const line of lines) values[line.id] = String(line.planned);
        return values;
      });
      setBudgetLines((cur) => ({ ...cur, ...next }));
      scheduleSave();
    },
    [selectedMonthKey, scheduleSave, ready]
  );

  /** One month's saved lines, read once. */
  const readMonthLines = useCallback(
    async (monthKey: string): Promise<BudgetLines> => {
      if (!user) throw new Error("Not signed in");
      const snapshot = await getDoc(doc(db, "users", user.uid, "budgets", monthKey));
      return (snapshot.exists() ? snapshot.data().lines ?? {} : {}) as BudgetLines;
    },
    [user]
  );

  return {
    selectedMonthKey,
    setSelectedMonthKey,
    budgetValues: ready ? budgetValues : {} as Record<string, string>,
    budgetLines: ready ? budgetLines : {} as BudgetLines,
    setBudgetValue,
    setBudgetLinesBulk,
    readMonthLines,
    saveStatus,
    flushSave,
    budgetLoading,
    error,
  };
}

export default useBudget;
