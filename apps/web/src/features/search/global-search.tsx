import { isSearchable, type SearchResultGroup } from "@micka/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CornerDownLeft, FileText, Loader2, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/features/auth/auth-context";
import { api } from "@/lib/api-client";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";
import { matchPages } from "./pages";

/** Recherche globale de l'en-tête : pages de l'application et données (produits, clients, documents…). */

interface Entry {
  key: string;
  title: string;
  subtitle: string | null;
  link: string;
}
interface Section {
  label: string;
  entries: Entry[];
}

function useGlobalSearch(query: string) {
  const { hasModule } = useAuth();
  const debounced = useDebouncedValue(query.trim(), 250);
  const enabled = isSearchable(debounced);
  const remote = useQuery({
    queryKey: ["search", debounced],
    queryFn: ({ signal }) => api.request<{ q: string; groups: SearchResultGroup[] }>(`/search?q=${encodeURIComponent(debounced)}`, { signal }),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const sections = useMemo<Section[]>(() => {
    if (!isSearchable(query)) return [];
    const pages = matchPages(query, (p) => p.modules.length === 0 || p.modules.some(hasModule));
    const pageSection: Section | null = pages.length
      ? { label: "Pages", entries: pages.map((p) => ({ key: `page:${p.path}`, title: p.label, subtitle: p.section, link: p.path })) }
      : null;
    const groups = enabled && remote.data?.q === debounced ? remote.data.groups : [];
    const toSection = (g: SearchResultGroup): Section => ({ label: g.label, entries: g.items.map((i) => ({ key: `${g.key}:${i.id}`, title: i.title, subtitle: i.subtitle, link: i.link })) });
    // Un numéro de document exact d'abord, puis les pages, puis le reste.
    return [...groups.filter((g) => g.exact).map(toSection), ...(pageSection ? [pageSection] : []), ...groups.filter((g) => !g.exact).map(toSection)];
  }, [query, debounced, enabled, remote.data, hasModule]);

  const pending = isSearchable(query) && (query.trim() !== debounced || remote.isFetching);
  return { sections, pending };
}

function Results({ query, sections, pending, active, onPick, onHover }: { query: string; sections: Section[]; pending: boolean; active: number; onPick: (e: Entry) => void; onHover: (i: number) => void }) {
  if (!isSearchable(query)) {
    return <p className="px-4 py-6 text-center text-sm text-muted-foreground">Tapez au moins 2 lettres : un produit, un client, un n° de facture, une page…</p>;
  }
  if (sections.length === 0) {
    return (
      <p className="flex items-center justify-center gap-2 px-4 py-6 text-center text-sm text-muted-foreground">
        {pending ? (
          <>
            <Loader2 className="size-4 animate-spin" /> Recherche…
          </>
        ) : (
          <>Aucun résultat pour « {query.trim()} ».</>
        )}
      </p>
    );
  }
  let index = -1;
  return (
    <div className="space-y-2 p-1.5" role="listbox" aria-label="Résultats de la recherche">
      {sections.map((s) => (
        <div key={s.label}>
          <p className="px-2.5 pt-1.5 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{s.label}</p>
          {s.entries.map((e) => {
            index++;
            const i = index;
            return (
              <button
                key={e.key}
                id={`gs-${i}`}
                type="button"
                role="option"
                aria-selected={active === i}
                // mousedown : garder le focus dans le champ jusqu'à la navigation.
                onMouseDown={(ev) => ev.preventDefault()}
                onClick={() => onPick(e)}
                onMouseMove={() => onHover(i)}
                className={cn("flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left", active === i && "bg-secondary")}
              >
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{e.title}</span>
                  {e.subtitle && <span className="block truncate text-xs text-muted-foreground">{e.subtitle}</span>}
                </span>
                {active === i && <CornerDownLeft className="size-3.5 shrink-0 text-muted-foreground" />}
              </button>
            );
          })}
        </div>
      ))}
      {pending && (
        <p className="flex items-center gap-2 px-2.5 py-1 text-xs text-muted-foreground">
          <Loader2 className="size-3 animate-spin" /> Recherche en cours…
        </p>
      )}
    </div>
  );
}

/** Champ + liste ; partagé par l'en-tête (ordinateur) et la fenêtre plein écran (téléphone). */
function SearchBox({ autoFocus, onDone, inputRef }: { autoFocus?: boolean; onDone?: () => void; inputRef?: React.RefObject<HTMLInputElement | null> }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const { sections, pending } = useGlobalSearch(query);
  const entries = sections.flatMap((s) => s.entries);
  const inline = !onDone;

  useEffect(() => setActive(0), [query, sections.length]);

  function pick(e: Entry) {
    navigate(e.link);
    setQuery("");
    setOpen(false);
    inputRef?.current?.blur();
    onDone?.();
  }

  function onKeyDown(ev: React.KeyboardEvent<HTMLInputElement>) {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      if (!entries.length) return;
      const next = (active + (ev.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length;
      setActive(next);
      document.getElementById(`gs-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (ev.key === "Enter") {
      const e = entries[active];
      if (e) {
        ev.preventDefault();
        pick(e);
      }
    } else if (ev.key === "Escape") {
      if (query) setQuery("");
      else {
        setOpen(false);
        inputRef?.current?.blur();
        onDone?.();
      }
    }
  }

  const show = inline ? open && query.length > 0 : true;
  return (
    <div className={cn("relative", inline ? "w-full" : "flex h-full flex-col")}>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={inputRef}
          type="search"
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          placeholder="Rechercher un produit, un client, une facture, une page…"
          aria-label="Recherche globale"
          aria-expanded={show}
          aria-activedescendant={show && entries.length ? `gs-${active}` : undefined}
          role="combobox"
          aria-autocomplete="list"
          className="h-10 w-full rounded-lg border bg-muted/60 pr-14 pl-9 text-sm placeholder:text-muted-foreground focus:bg-card focus:ring-[3px] focus:ring-ring/30 focus:outline-none"
        />
        {inline && !query && (
          <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border bg-card px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">Ctrl K</kbd>
        )}
      </div>
      {show && (
        <div
          className={cn(
            inline ? "absolute top-full right-0 left-0 z-50 mt-1.5 max-h-[70vh] overflow-y-auto rounded-xl border bg-card shadow-xl" : "mt-3 min-h-0 flex-1 overflow-y-auto",
          )}
        >
          <Results query={query} sections={sections} pending={pending} active={active} onPick={pick} onHover={setActive} />
        </div>
      )}
    </div>
  );
}

/** Recherche de l'en-tête : champ sur ordinateur, loupe + plein écran sur téléphone ; raccourcis Ctrl+K et « / ». */
export function GlobalSearch() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      const target = ev.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if ((ev.key === "k" || ev.key === "K") && (ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
      } else if (ev.key === "/" && !typing) {
        ev.preventDefault();
      } else return;
      // Champ visible (ordinateur) sinon fenêtre plein écran (téléphone).
      if (inputRef.current && inputRef.current.offsetParent !== null) inputRef.current.focus();
      else setMobileOpen(true);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <div className="hidden max-w-md flex-1 md:block">
        <SearchBox inputRef={inputRef} />
      </div>
      <Button variant="ghost" size="icon" className="md:hidden" aria-label="Rechercher" onClick={() => setMobileOpen(true)}>
        <Search className="size-5" />
      </Button>
      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent className="top-0 left-0 flex h-[100dvh] max-w-none translate-x-0 translate-y-0 flex-col rounded-none border-0 p-4 sm:top-[10vh] sm:left-1/2 sm:h-[70vh] sm:max-w-lg sm:-translate-x-1/2 sm:rounded-xl sm:border">
          <div className="flex items-center justify-between">
            <DialogTitle>Rechercher</DialogTitle>
            <Button variant="ghost" size="icon" aria-label="Fermer" onClick={() => setMobileOpen(false)}>
              <X className="size-5" />
            </Button>
          </div>
          <div className="min-h-0 flex-1">
            <SearchBox autoFocus onDone={() => setMobileOpen(false)} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
