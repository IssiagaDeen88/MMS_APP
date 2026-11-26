import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

interface PaginationProps {
  page: number;
  pageCount: number;
  total: number;
  onPageChange: (page: number) => void;
  /** Ex. « utilisateur » → « 12 utilisateurs ». */
  noun: string;
}

export function Pagination({ page, pageCount, total, onPageChange, noun }: PaginationProps) {
  return (
    <div className="flex items-center justify-between gap-4 px-1 pt-4 text-sm text-muted-foreground">
      <span>
        {total} {noun}
        {total > 1 ? "s" : ""}
      </span>
      {pageCount > 1 && (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            aria-label="Page précédente"
          >
            <ChevronLeft />
          </Button>
          <span>
            Page {page} sur {pageCount}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= pageCount}
            aria-label="Page suivante"
          >
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  );
}
