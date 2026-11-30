import { Loader2, Printer } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOGO } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * Cadre commun de toutes les impressions (factures, reçus, devis, bons…), imprimées depuis le navigateur :
 * - l'aperçu à l'écran a la taille et les marges de la feuille ;
 * - A4 : portrait ou paysage, choisi automatiquement quand un tableau est trop large pour le portrait
 *   (en-têtes longs, beaucoup de colonnes) ; l'utilisateur peut forcer l'un ou l'autre ;
 * - l'impression ne se lance qu'une fois le logo et les images chargés.
 */

type Orientation = "portrait" | "landscape";
type Choice = Orientation | "auto";

/** Marge de la feuille A4 (identique à l'écran et sur papier). */
const MARGIN_MM = 14;
const MM = 96 / 25.4;
/** Largeur utile d'une page A4 portrait, en pixels CSS. */
const PORTRAIT_CONTENT_PX = (210 - 2 * MARGIN_MM) * MM;
/** Un texte de cellule plus long peut passer à la ligne : on ne le compte pas au-delà de cette largeur. */
const WRAPPABLE_CELL_PX = 50 * MM;

const OrientationContext = createContext<Orientation>("portrait");
export const usePrintOrientation = () => useContext(OrientationContext);

/** Largeur nécessaire à un tableau pour que les en-têtes et les montants tiennent sur une ligne. */
function neededTableWidth(table: HTMLTableElement, ctx: CanvasRenderingContext2D): number {
  const widths: number[] = [];
  for (const row of [...table.rows].slice(0, 200)) {
    [...row.cells].forEach((cell, i) => {
      if (cell.colSpan > 1) return;
      const style = getComputedStyle(cell);
      ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const text = Math.max(0, ...(cell.innerText || "").split("\n").map((line) => ctx.measureText(line.trim()).width));
      const w = (cell.tagName === "TH" ? text : Math.min(text, WRAPPABLE_CELL_PX)) + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      widths[i] = Math.max(widths[i] ?? 0, w);
    });
  }
  return widths.reduce((s, w) => s + w, 0);
}

function needsLandscape(root: HTMLElement): boolean {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return false;
  return [...root.querySelectorAll("table")].some((t) => neededTableWidth(t, ctx) > PORTRAIT_CONTENT_PX + 1);
}

/** Attend le chargement (et le décodage) des images : sans cela, le logo peut manquer à l'impression. */
async function imagesReady(root: HTMLElement, timeoutMs = 5000) {
  const all = [...root.querySelectorAll("img")].map((img) =>
    img.complete
      ? img.decode().catch(() => undefined)
      : new Promise<void>((resolve) => {
          img.addEventListener("load", () => resolve(), { once: true });
          img.addEventListener("error", () => resolve(), { once: true });
        }),
  );
  await Promise.race([Promise.all(all), new Promise((r) => setTimeout(r, timeoutMs))]);
}

export function PrintShell({
  title,
  error = false,
  page,
  autoPrint = true,
  toolbar,
  children,
}: {
  /** Titre de l'onglet ; undefined tant que le document n'est pas chargé. */
  title: string | undefined;
  error?: boolean;
  /** « a4 » ou largeur du ticket en mm (58 / 80). */
  page: "a4" | number;
  autoPrint?: boolean;
  /** Boutons propres au document (format, largeur du ticket…). */
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  const ready = title !== undefined;
  const content = useRef<HTMLDivElement>(null);
  const [choice, setChoice] = useState<Choice>("auto");
  const [auto, setAuto] = useState<Orientation | null>(null);
  const [printed, setPrinted] = useState(false);
  const isA4 = page === "a4";
  const orientation: Orientation = choice === "auto" ? (auto ?? "portrait") : choice;

  useEffect(() => {
    document.title = title ?? "Impression";
  }, [title]);

  // Orientation automatique : mesurée une fois le document affiché (et à chaque changement de format).
  useLayoutEffect(() => {
    if (!ready || !isA4 || !content.current) return;
    setAuto(needsLandscape(content.current) ? "landscape" : "portrait");
  }, [ready, isA4, page, children]);

  // Impression automatique : orientation décidée et images chargées.
  useEffect(() => {
    if (!ready || printed || !autoPrint || (isA4 && auto === null)) return;
    setPrinted(true);
    let cancelled = false;
    void (async () => {
      if (content.current) await imagesReady(content.current);
      // Laisse le navigateur appliquer la mise en page (@page) avant d'ouvrir la fenêtre d'impression.
      await new Promise((r) => setTimeout(r, 150));
      if (!cancelled) window.print();
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, printed, autoPrint, isA4, auto]);

  if (!ready) {
    return <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">{error ? "Document introuvable." : <Loader2 className="size-5 animate-spin" />}</div>;
  }

  const pageCss = isA4 ? `@page { size: A4 ${orientation}; margin: ${MARGIN_MM}mm; }` : `@page { size: ${page}mm auto; margin: 2mm; }`;

  return (
    <OrientationContext.Provider value={orientation}>
      <div className="min-h-screen bg-muted/40 print:bg-white">
        <style>{`${pageCss} html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }`}</style>
        <div className="flex flex-wrap items-center justify-center gap-2 border-b bg-card p-3 print:hidden">
          {toolbar}
          {isA4 && (
            <>
              {toolbar && <Divider />}
              {(["auto", "portrait", "landscape"] as const).map((c) => (
                <Button key={c} variant={choice === c ? "secondary" : "ghost"} size="sm" onClick={() => setChoice(c)}>
                  {c === "auto" ? `Auto (${(auto ?? "portrait") === "landscape" ? "paysage" : "portrait"})` : c === "portrait" ? "Portrait" : "Paysage"}
                </Button>
              ))}
            </>
          )}
          <Divider />
          <Button size="sm" onClick={() => window.print()}>
            <Printer />
            Imprimer
          </Button>
        </div>
        <div ref={content} className="flex justify-center overflow-x-auto p-6 print:block print:overflow-visible print:p-0">
          {children}
        </div>
      </div>
    </OrientationContext.Provider>
  );
}

const Divider = () => <span className="mx-2 h-5 w-px bg-border" />;

/** Feuille A4 : aux dimensions et marges du papier à l'écran, pleine page à l'impression. */
export function A4Sheet({ children, className }: { children: ReactNode; className?: string }) {
  const orientation = usePrintOrientation();
  return (
    <div
      className={cn(
        // p-[14mm] = MARGIN_MM : à l'écran, les marges de la feuille ; à l'impression, @page s'en charge.
        "shrink-0 bg-white p-[14mm] text-[12px] text-black shadow print:min-h-0 print:w-auto print:p-0 print:shadow-none",
        orientation === "landscape" ? "min-h-[210mm] w-[297mm]" : "min-h-[297mm] w-[210mm]",
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Logo de l'entreprise sur les documents (logo Micka Multi-Services tant qu'aucun n'a été envoyé).
 * A4 : en couleur, bien lisible. Ticket : noir et blanc contrasté pour les imprimantes thermiques.
 */
export function PrintLogo({ url, variant }: { url: string | null | undefined; variant: "a4" | "ticket" }) {
  return (
    <img
      src={url || DEFAULT_LOGO}
      alt=""
      className={variant === "a4" ? "mb-3 h-auto max-h-24 w-auto max-w-[65mm] object-contain object-left" : "mx-auto mb-1.5 h-auto max-h-16 w-auto max-w-[85%] object-contain contrast-150 grayscale"}
    />
  );
}
