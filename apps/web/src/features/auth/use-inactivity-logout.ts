import { useCallback, useEffect, useRef, useState } from "react";

/** Déconnexion après 30 minutes sans activité (cahier des charges, section 3.6). */
export const INACTIVITY_TIMEOUT_MS = 30 * 60_000;
/** Avertissement affiché 1 minute avant. */
export const INACTIVITY_WARNING_MS = 60_000;

/** Partagé entre les onglets : une activité dans un onglet garde les autres connectés. */
const STORAGE_KEY = "micka:last-activity";
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "mousemove"] as const;
const WRITE_THROTTLE_MS = 5_000;

function readLastActivity(): number {
  const value = Number(localStorage.getItem(STORAGE_KEY));
  return Number.isFinite(value) && value > 0 ? value : Date.now();
}

/** Enregistre une activité maintenant (connexion réussie, « Rester connecté »). */
export function touchActivity(): void {
  localStorage.setItem(STORAGE_KEY, String(Date.now()));
}

/** Vrai si la dernière activité connue date de plus de 30 minutes (navigateur rouvert plus tard). */
export function isInactivityExpired(): boolean {
  return Date.now() - readLastActivity() >= INACTIVITY_TIMEOUT_MS;
}

/**
 * Surveille l'activité de l'utilisateur.
 * Renvoie le nombre de secondes restantes pendant l'avertissement (null sinon)
 * et une fonction « Rester connecté ».
 */
export function useInactivityLogout(enabled: boolean, onTimeout: () => void) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const lastWrite = useRef(0);
  const secondsLeftRef = useRef<number | null>(null);
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;

  const markActivity = useCallback((force = false) => {
    const now = Date.now();
    if (!force && now - lastWrite.current < WRITE_THROTTLE_MS) return;
    lastWrite.current = now;
    localStorage.setItem(STORAGE_KEY, String(now));
  }, []);

  useEffect(() => {
    if (!enabled) {
      setSecondsLeft(null);
      return;
    }

    const onActivity = () => {
      // Pendant l'avertissement, seul le bouton « Rester connecté » prolonge la session.
      if (secondsLeftRef.current === null) markActivity();
    };
    for (const event of ACTIVITY_EVENTS) window.addEventListener(event, onActivity, { passive: true });

    const timer = window.setInterval(() => {
      const remaining = readLastActivity() + INACTIVITY_TIMEOUT_MS - Date.now();
      if (remaining <= 0) {
        setSecondsLeft(null);
        secondsLeftRef.current = null;
        onTimeoutRef.current();
      } else if (remaining <= INACTIVITY_WARNING_MS) {
        const seconds = Math.ceil(remaining / 1000);
        secondsLeftRef.current = seconds;
        setSecondsLeft(seconds);
      } else if (secondsLeftRef.current !== null) {
        // Activité dans un autre onglet : l'avertissement disparaît.
        secondsLeftRef.current = null;
        setSecondsLeft(null);
      }
    }, 1_000);

    return () => {
      for (const event of ACTIVITY_EVENTS) window.removeEventListener(event, onActivity);
      window.clearInterval(timer);
    };
  }, [enabled, markActivity]);

  const stayConnected = useCallback(() => {
    secondsLeftRef.current = null;
    setSecondsLeft(null);
    markActivity(true);
  }, [markActivity]);

  return { secondsLeft, stayConnected };
}
