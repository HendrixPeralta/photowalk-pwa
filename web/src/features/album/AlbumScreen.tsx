"use client";

import { Fragment, useId, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { MsIcon } from "@/components/icons/MsIcon";
import { useImageUrl, useThumbUrl } from "@/components/useImageUrl";
import { openAnalysis } from "@/features/analysis/request";
import { ShareImageModal, type ShareChoice } from "@/features/share/ShareImageModal";
import { byLightness } from "@/lib/color";
import { themeById } from "@/lib/content/themes";
import { getImage } from "@/lib/db";
import { t } from "@/lib/i18n/core";
import { storedPhotoFile, storedPhotoWithGuideFile } from "@/lib/shareImages";
import { formatDate, parseTags } from "@/lib/util";
import { useAppStore } from "@/state/appStore";
import type { AlbumItem } from "@/state/types";
import { closeModal, openModal } from "@/state/ui";
import { FilterBar } from "./FilterBar";
import { matchesFilters, useAlbumFilters } from "./filters";
import { deleteReference, NOTE_MAX, updateReferenceInfo } from "./references";

/** Saved references, filterable by look, lens, settings and place, and searchable. */
export function AlbumScreen() {
  const album = useAppStore((s) => s.album);
  const filters = useAlbumFilters();
  const items = album.filter((item) => matchesFilters(item, filters));

  return (
    <section className="view" data-view="album">
      <FilterBar />

      {!items.length && (
        <p className="empty-state-sm">
          {album.length ? t("No references match these filters.") : t("No references yet. Save one from the Analysis tab.")}
        </p>
      )}
      <div className="album-grid">
        {items.map((item) => <AlbumThumb key={item.id} item={item} />)}
      </div>
    </section>
  );
}

function AlbumThumb({ item }: { item: AlbumItem }) {
  const url = useThumbUrl(item.imageId);
  return (
    <button
      type="button"
      className="album-thumb"
      data-track="album.open-reference"
      aria-label={item.author ? t("{shape}, photo by {name}", { shape: t(item.aspectLabel), name: item.author.name }) : t(item.aspectLabel)}
      style={url ? { backgroundImage: `url("${url}")` } : undefined}
      onClick={() => openReference(item.id)}
    >
      {/* Saved from someone else's shot in a room: their photo, like a tag on a post. */}
      {item.author && <span className="album-thumb-author"><Avatar user={item.author} /></span>}
    </button>
  );
}

/** A saved reference to other apps: the photo as stored, or with its saved guide drawn on. */
function shareReference(item: AlbumItem): void {
  const stored = async () => {
    const blob = await getImage(item.imageId);
    if (!blob) throw new Error("photo missing from storage");
    return blob;
  };
  const choices: ShareChoice[] = [
    { key: "photo", label: t("Photo"), icon: "image-plus", build: async () => storedPhotoFile(await stored()) },
  ];
  const overlay = item.overlay;
  if (overlay && overlay.type !== "none") {
    choices.push({ key: "guide", label: t("With guide"), icon: "grid", build: async () => storedPhotoWithGuideFile(await stored(), overlay) });
  }
  openModal(<ShareImageModal choices={choices} back={() => openReference(item.id)} />);
}

/** Opens a reference's detail pop-up, which brings its own header and close button. */
function openReference(id: string): void {
  openModal(<ReferenceDetail id={id} />, { bare: true });
}

/**
 * One reference, as one card split by hairlines: the saved date and Close,
 * the photo with its camera settings and colors, the tags (its own can be
 * added and removed right here), any note, and the actions.
 */
function ReferenceDetail({ id }: { id: string }) {
  const item = useAppStore((s) => s.album.find((i) => i.id === id));
  const customThemes = useAppStore((s) => s.customThemes);
  const url = useImageUrl(item?.imageId);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  // Set by Escape so the blur that follows drops the new tag instead of saving it.
  const cancelled = useRef(false);
  if (!item) return null;

  const theme = themeById(item.themeId, customThemes);
  const labels = [item.aspectLabel, item.brightnessLabel, item.colorName, item.focalLabel, item.apertureLabel]
    .filter((label): label is NonNullable<typeof label> => Boolean(label));
  const notes = (item.notes ?? []).filter((n) => n?.a);
  const settings = [item.exif?.focalLength, item.exif?.aperture, item.exif?.shutter];
  const setTags = (tags: string[]) => updateReferenceInfo(item.id, { tags: tags.join(", "), note: item.note ?? "" }, { quiet: true });
  const commitDraft = () => {
    if (cancelled.current) {
      cancelled.current = false;
      setDraft("");
      setAdding(false);
      return;
    }
    const added = parseTags(draft).filter((tag) => !item.tags.includes(tag));
    if (added.length) setTags([...item.tags, ...added]);
    setDraft("");
    setAdding(false);
  };

  return (
    <div className="ds-dialog-body ref-detail">
      <header className="ref-detail-head">
        <div className="ds-inline-sm">
          <MsIcon name="calendar-today" className="c-secondary" />
          <h2 className="ds-heading t-label-sm t-mono t-num c-on-surface">{t("Saved {date}", { date: formatDate(item.savedAt) })}</h2>
        </div>
        <button type="button" className="ds-btn ds-btn-secondary ds-btn-icon ds-dialog-close" aria-label={t("Close")} onClick={closeModal}>
          <MsIcon name="close" />
        </button>
      </header>

      <section className="ref-detail-section">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimize */}
        {url && <img className="detail-image" src={url} alt={t("Saved reference")} />}
        {url === null && <p className="ds-text t-body-md c-variant">{t("This photo is missing from storage.")}</p>}
        <div className="ref-detail-strip">
          {settings.some(Boolean) && (
            <p className="ref-detail-settings t-label-sm t-mono t-num">
              {settings.map((value, i) => (
                <Fragment key={i}>
                  {i > 0 && <span className="c-secondary" aria-hidden="true">&bull;</span>}
                  <span className={value ? "c-on-surface" : "c-variant"}>{value || "--"}</span>
                </Fragment>
              ))}
            </p>
          )}
          {item.colors.length > 0 && (
            <div className="ref-detail-palette" role="img" aria-label={t("Color palette")}>
              {byLightness(item.colors).map((hex, i) => <span key={i} style={{ background: hex }} title={hex} />)}
            </div>
          )}
        </div>
      </section>

      <section className="ref-detail-section ref-detail-tags">
        <div className="ref-detail-row">
          <span className="t-label-sm t-caps c-variant">{t("Tags")}</span>
          {!adding && (
            <button type="button" className="ref-chip ref-chip-action" onClick={() => setAdding(true)}>
              <MsIcon name="add" />
              <span>{t("Add tag")}</span>
            </button>
          )}
        </div>
        <div className="ref-chips tag-list">
          {labels.map((label) => <span key={label} className="ref-chip">{t(label)}</span>)}
          {theme && <span className="ref-chip">{t("Walk: {theme}", { theme: theme.title })}</span>}
          {item.tags.map((tag) => (
            <span key={tag} className="ref-chip tag">
              {tag}
              <button
                type="button"
                className="ref-chip-remove"
                aria-label={t("Remove tag {tag}", { tag })}
                onClick={() => setTags(item.tags.filter((other) => other !== tag))}
              >
                <MsIcon name="close" />
              </button>
            </span>
          ))}
          {adding && (
            <input
              type="text"
              className="ref-chip ref-chip-input"
              placeholder={t("New tag")}
              aria-label={t("New tag")}
              value={draft}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitDraft}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); commitDraft(); }
                // Escape drops the new tag without closing the pop-up.
                if (e.key === "Escape") { e.preventDefault(); cancelled.current = true; e.currentTarget.blur(); }
              }}
            />
          )}
        </div>
      </section>

      {(item.note || notes.length > 0) && (
        <section className="ref-detail-section">
          {item.note && <p className="detail-note ds-text t-body-md c-on-surface">{item.note}</p>}
          {notes.length > 0 && (
            <>
              <span className="t-label-sm t-caps c-variant">{t("Your notes")}</span>
              <dl className="exif-list notes-list">
                {notes.map((n, i) => [<dt key={`q${i}`}>{n.q}</dt>, <dd key={`a${i}`}>{n.a}</dd>])}
              </dl>
            </>
          )}
        </section>
      )}

      <footer className="ref-detail-actions">
        {url && (
          <button
            type="button"
            className="ds-btn ds-btn-primary ds-grow"
            onClick={() => {
              closeModal();
              openAnalysis({ imageId: item.imageId, exif: item.exif, albumItemId: item.id, overlay: item.overlay, tags: item.tags }, "album");
            }}
          >
            {t("Analyze this shot")}
          </button>
        )}
        <button
          type="button"
          className="ds-btn ds-btn-secondary ds-btn-icon"
          aria-label={t("Edit tags and note")}
          title={t("Edit tags and note")}
          data-track="album.edit-info"
          onClick={() => openModal(<EditReferenceInfo id={item.id} />)}
        >
          <MsIcon name="edit" />
        </button>
        {url && (
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-icon"
            aria-label={t("Share to apps")}
            title={t("Share to apps")}
            data-track="album.share-apps"
            onClick={() => shareReference(item)}
          >
            <MsIcon name="share" />
          </button>
        )}
        <button
          type="button"
          className="ds-btn ds-btn-danger ds-btn-icon"
          aria-label={t("Delete from Album")}
          title={t("Delete from Album")}
          data-track="album.delete"
          onClick={() => {
            closeModal();
            void deleteReference(item.id);
          }}
        >
          <MsIcon name="delete" />
        </button>
      </footer>
    </div>
  );
}

/** A reference's tags and note, edited in place. Save or Back return to its detail view. */
function EditReferenceInfo({ id }: { id: string }) {
  const item = useAppStore((s) => s.album.find((i) => i.id === id));
  const [tags, setTags] = useState(() => item?.tags.join(", ") ?? "");
  const [note, setNote] = useState(() => item?.note ?? "");
  const tagsId = useId();
  const noteId = useId();
  if (!item) return null;

  const back = () => openReference(id);
  const save = () => {
    updateReferenceInfo(id, { tags, note });
    back();
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }}>
      <h3>{t("Edit tags and note")}</h3>
      <label className="label-caps edit-info-label" htmlFor={tagsId}>{t("Tags")}</label>
      <input
        id={tagsId}
        type="text"
        className="text-input"
        placeholder={t("Tags, comma separated (e.g. bridge, sunset)")}
        value={tags}
        onChange={(e) => setTags(e.target.value)}
        autoFocus
      />
      <label className="label-caps edit-info-label" htmlFor={noteId}>{t("Note")}</label>
      <textarea
        id={noteId}
        className="text-input edit-info-note"
        rows={3}
        maxLength={NOTE_MAX}
        placeholder={t("What you want to remember about this shot")}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="theme-actions theme-actions-row">
        <button type="button" className="btn btn-ghost" onClick={back}>{t("Back")}</button>
        <button type="submit" className="btn btn-primary">{t("Save")}</button>
      </div>
    </form>
  );
}
