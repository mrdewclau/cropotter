import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icon.js";

export function MoreTools({ videoAvailable }: { videoAvailable: boolean }) {
  const [open, setOpen] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const focusFirst = useRef(false);
  useEffect(() => {
    if (!open) return;
    if (focusFirst.current) {
      group.current
        ?.querySelector<HTMLAnchorElement>("li a")
        ?.focus({ preventScroll: true });
      focusFirst.current = false;
    }
    function dismiss(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !group.current?.contains(event.target)
      )
        setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  function closeAndFocus() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  return (
    <div
      className="more-tools"
      ref={group}
      onBlur={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          closeAndFocus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="text-button more-tools-trigger"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={(event) => {
          focusFirst.current = !open && event.detail === 0;
          setOpen(!open);
        }}
      >
        More
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="m2.5 4.5 3.5 3.5 3.5-3.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <ul className="more-tools-panel" id={menuId} hidden={!open}>
        {videoAvailable && (
          <li>
            <a
              href="/video/"
              target="_blank"
              rel="noopener"
              onClick={closeAndFocus}
            >
              <span className="more-tools-icon">
                <Icon name="download" size={16} />
              </span>
              <span>
                <strong>Video Downloader</strong>
                <small>Watch or save a video</small>
              </span>
            </a>
          </li>
        )}
        <li>
          <a
            href="/fit/"
            target="_blank"
            rel="noopener"
            onClick={closeAndFocus}
          >
            <span className="more-tools-icon">
              <Icon name="crop" size={16} />
            </span>
            <span>
              <strong>Fit to Size</strong>
              <small>Compress or convert a photo</small>
            </span>
          </a>
        </li>
        <li>
          <a
            href="/audio/"
            target="_blank"
            rel="noopener"
            onClick={closeAndFocus}
          >
            <span className="more-tools-icon">
              <Icon name="download" size={16} />
            </span>
            <span>
              <strong>Video to Audio</strong>
              <small>Extract the soundtrack</small>
            </span>
          </a>
        </li>
        <li>
          <a
            href="/photos-to-pdf/"
            target="_blank"
            rel="noopener"
            onClick={closeAndFocus}
          >
            <span className="more-tools-icon">
              <Icon name="download" size={16} />
            </span>
            <span>
              <strong>Photos to PDF</strong>
              <small>Arrange photos in one PDF</small>
            </span>
          </a>
        </li>
      </ul>
    </div>
  );
}
