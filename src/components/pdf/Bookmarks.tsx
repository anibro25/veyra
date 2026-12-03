import { Bookmark, BookmarkPlus, Pencil, Trash2 } from "lucide-react";
import type { BookmarkRow } from "../../lib/types";
import { Button, IconButton, cx } from "../ui/controls";

export function Bookmarks({
  bookmarks,
  currentPage,
  onSelect,
  onAdd,
  onRename,
  onDelete,
}: {
  bookmarks: BookmarkRow[];
  currentPage: number;
  onSelect: (page: number) => void;
  onAdd: () => void;
  onRename: (b: BookmarkRow) => void;
  onDelete: (b: BookmarkRow) => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="p-2">
        <Button className="w-full" icon={<BookmarkPlus size={15} />} onClick={onAdd}>
          Bookmark page {currentPage}
        </Button>
      </div>
      {bookmarks.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-8 text-center">
          <Bookmark size={22} className="text-subtle" />
          <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
            No bookmarks yet. Press <span className="font-medium text-text">Ctrl+B</span> to bookmark the page you are
            reading.
          </p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-1.5 pb-2" role="list">
          {bookmarks.map((b) => (
            <div
              key={b.id}
              role="listitem"
              className={cx(
                "group flex items-center gap-1 rounded-md pr-1 hover:bg-hover",
                b.page === currentPage && "bg-accent/10",
              )}
            >
              <button
                type="button"
                onClick={() => onSelect(b.page)}
                className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left"
              >
                <Bookmark size={14} className="shrink-0 text-accent" />
                <span className="min-w-0 flex-1 truncate text-[12.5px]">{b.label}</span>
                <span className="shrink-0 text-[11.5px] text-subtle">p. {b.page}</span>
              </button>
              <IconButton label="Rename bookmark" size="sm" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => onRename(b)}>
                <Pencil size={13} />
              </IconButton>
              <IconButton label="Delete bookmark" size="sm" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => onDelete(b)}>
                <Trash2 size={13} />
              </IconButton>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
