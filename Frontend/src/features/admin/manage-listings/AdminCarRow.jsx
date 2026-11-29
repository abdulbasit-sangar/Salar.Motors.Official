import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import {
  CameraIcon,
  CarSilhouetteIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DeleteIcon,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  MapPinIcon,
  MaximizeIcon,
  SlidersIcon,
  StarIcon,
} from "../../../shared/components/icons.jsx";
import { Spinner } from "../../../shared/components/Spinner.jsx";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../../store/auth/AuthContext.jsx";
import { areaPath } from "../../../shared/utils/areaPath.js";
import {
  IMAGE_LIMITS,
  countValidImages,
  getPublishStatus,
  getPublishMessages,
} from "../../../shared/utils/imageRules.js";
import {
  carLocation,
  carTitle,
  formatPrice,
  getPrimaryImage,
} from "../../../shared/utils/format.js";

const getImageUrl = (image) => {
  if (typeof image === "string") return image;
  return image?.url || image?.secure_url || image?.src || "";
};

// One shared look for every row action: a 40px icon button with its
// meaning in title + aria-label (hover shows the text as a tooltip).
// Toggle buttons get a tinted "on" state so featured / hidden / sold
// read at a glance without any text.
const actionButtonClass =
  "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg " +
  "border border-[#E1E4E8] bg-white text-[#5B6470] transition-colors duration-150 " +
  "hover:bg-[#F3F4F6] hover:text-[#1F2937] " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass focus-visible:ring-offset-1 " +
  "disabled:cursor-not-allowed disabled:opacity-50";

const actionToneClass = {
  featureOn:
    "border-[#EBD8A8] bg-[#FFF4D9] text-[#805713] hover:bg-[#FCEFCB] hover:text-[#805713]",
  hideOn:
    "border-[#F0CACA] bg-[#FCECEC] text-[#A52B2B] hover:bg-[#F9DEDE] hover:text-[#A52B2B]",
  soldOn:
    "border-[#CBE6D1] bg-[#EAF6ED] text-[#24683A] hover:bg-[#DDF0E2] hover:text-[#24683A]",
  danger:
    "hover:border-[#F0CACA] hover:bg-[#FCECEC] hover:text-[#A52B2B]",
};

const RowActionButton = ({
  label,
  onClick,
  disabled,
  pressed,
  tone,
  busy,
  children,
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled || busy}
    aria-label={label}
    title={label}
    aria-pressed={pressed}
    className={clsx(actionButtonClass, tone && actionToneClass[tone])}
  >
    {busy ? <Spinner size={18} /> : children}
  </button>
);

const RowActionLink = ({ label, to, children }) => (
  <Link
    to={to}
    aria-label={label}
    title={label}
    className={actionButtonClass}
  >
    {children}
  </Link>
);

export const AdminCarRow = ({
  car,
  onToggleFeatured,
  onToggleHide,
  onToggleSold,
  onEditFeatures,
  onManageImages,
  onDelete,
  pending,
  imageLimits = IMAGE_LIMITS,
}) => {
  const { t } = useTranslation("admin");
  const primaryImage = getPrimaryImage(car);
  const location = carLocation(car);
  const { admin } = useAuth();
  const isSuperAdmin = admin?.role === "superadmin";

  const [galleryOpen, setGalleryOpen] = useState(false);
  const [activeImage, setActiveImage] = useState(0);

  const galleryImages = useMemo(() => {
    const validImages = (Array.isArray(car.images) ? car.images : [])
      .map((image) => ({
        url: getImageUrl(image),
        id: image?.public_id || getImageUrl(image),
      }))
      .filter((image) => image.url);

    if (!validImages.length && primaryImage) {
      return [{ url: primaryImage, id: primaryImage }];
    }

    return validImages;
  }, [car.images, primaryImage]);

  const publishStatus = getPublishStatus(
    countValidImages(car.images),
    imageLimits,
  );
  const publishText = getPublishMessages(t, publishStatus);
  const blockedFromPublish = car.isHidden && !publishStatus.canPublish;
  const hintId = `publish-hint-${car._id}`;
  const imageCount = galleryImages.length;

  useEffect(() => {
    if (!galleryOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event) => {
      if (event.key === "Escape") setGalleryOpen(false);

      if (imageCount > 1 && event.key === "ArrowRight") {
        setActiveImage((current) => (current + 1) % imageCount);
      }

      if (imageCount > 1 && event.key === "ArrowLeft") {
        setActiveImage(
          (current) => (current - 1 + imageCount) % imageCount,
        );
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [galleryOpen, imageCount]);

  const openGallery = () => {
    if (!galleryImages.length) {
      // Managers cannot manage pictures — for them an empty gallery
      // simply does nothing instead of opening the image manager.
      if (isSuperAdmin) onManageImages(car);
      return;
    }

    const primaryIndex = galleryImages.findIndex(
      (image) => image.url === primaryImage,
    );

    setActiveImage(Math.max(0, primaryIndex));
    setGalleryOpen(true);
  };

  const changeImage = (direction) => {
    setActiveImage(
      (current) => (current + direction + imageCount) % imageCount,
    );
  };

  return (
    <>
      <article className="group overflow-hidden rounded-2xl border border-card bg-card shadow-sm transition-all duration-200 hover:border-brass/35 hover:shadow-lg">
        {/* Single row: thumbnail | details | price | icon actions.
            On phones the icon actions wrap to a second line; from sm up
            the whole listing is one row. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3 p-3 sm:flex-nowrap sm:gap-4 sm:p-4">
          {/* Vehicle image — click opens the full-screen viewer */}
          <button
            type="button"
            onClick={openGallery}
            aria-label={t("row.viewPhotos", { title: carTitle(car) })}
            title={t("row.viewPhotos", { title: carTitle(car) })}
            className="group/thumb relative h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-[#F2F0EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass focus-visible:ring-offset-2 sm:h-[84px] sm:w-28"
          >
            {primaryImage ? (
              <img
                src={primaryImage}
                alt={carTitle(car)}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-200 group-hover/thumb:scale-105"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center">
                <CarSilhouetteIcon className="h-12 w-16 text-steel" />
              </span>
            )}

            <span
              aria-hidden="true"
              className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition-all duration-200 group-hover/thumb:bg-black/25 group-hover/thumb:opacity-100"
            >
              <MaximizeIcon className="h-5 w-5 text-white" />
            </span>

            <span className="absolute bottom-1.5 start-1.5 inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
              <CameraIcon className="h-3 w-3 text-current" aria-hidden="true" />
              {imageCount}
            </span>
          </button>

          {/* Vehicle details */}
          <div className="min-w-44 flex-1">
            <div className="flex min-w-0 items-baseline gap-3">
              <h3
                title={carTitle(car)}
                className="min-w-0 flex-1 truncate font-display text-[15px] font-semibold leading-snug text-card sm:text-base"
              >
                {carTitle(car)}
              </h3>

              <p className="hidden shrink-0 font-mono text-[15px] font-semibold tabular-nums text-brass-dark sm:block">
                {formatPrice(car.price, car.currency)}
              </p>
            </div>

            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[13px] text-card-muted">
              <MapPinIcon
                className="h-3.5 w-3.5 shrink-0 text-current"
                aria-hidden="true"
              />
              <span className="min-w-0 truncate">{location}</span>
              <span className="shrink-0 font-semibold text-brass-dark sm:hidden">
                {formatPrice(car.price, car.currency)}
              </span>
            </p>

            {/* Listing status */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex min-h-6 items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-medium ${
                  car.featured
                    ? "border-[#EBD8A8] bg-[#FFF4D9] text-[#805713]"
                    : "border-[#E2E5E9] bg-[#F2F3F5] text-[#626975]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1 w-1 rounded-full ${
                    car.featured ? "bg-[#B8863A]" : "bg-[#9298A2]"
                  }`}
                />
                {car.featured
                  ? t("row.featured")
                  : t("row.notFeatured")}
              </span>

              <span
                className={`inline-flex min-h-6 items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-medium ${
                  car.isHidden
                    ? "border-[#F0CACA] bg-[#FCECEC] text-[#A52B2B]"
                    : "border-[#CBE6D1] bg-[#EAF6ED] text-[#24683A]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1 w-1 rounded-full ${
                    car.isHidden ? "bg-[#C33333]" : "bg-[#2F8F4E]"
                  }`}
                />
                {car.isHidden ? t("row.hidden") : t("row.visible")}
              </span>

              <span
                className={`inline-flex min-h-6 items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-medium ${
                  car.isSold
                    ? "border-[#F0CACA] bg-[#FCECEC] text-[#A52B2B]"
                    : "border-[#CBE6D1] bg-[#EAF6ED] text-[#24683A]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1 w-1 rounded-full ${
                    car.isSold ? "bg-[#C33333]" : "bg-[#2F8F4E]"
                  }`}
                />
                {car.isSold ? t("row.sold") : t("row.available")}
              </span>
            </div>

            {/* Publishing requirements */}
            {blockedFromPublish && (
              <p
                id={hintId}
                className="mt-2 rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-xs leading-relaxed text-danger"
              >
                {publishText.requirementMessage}{" "}
                {publishText.missingMessage}
              </p>
            )}
          </div>

          {/* Icon actions — no more big text buttons */}
          <div className="ms-auto flex shrink-0 items-center gap-1.5">
            <RowActionLink
              label={t("row.editVehicle")}
              to={areaPath(admin?.role, `/listings/${car._id}/edit`)}
            >
              <EditIcon className="h-[18px] w-[18px] text-current" />
            </RowActionLink>

            <RowActionLink label={t("row.viewLive")} to={`/cars/${car._id}`}>
              <EyeIcon className="h-[18px] w-[18px] text-current" />
            </RowActionLink>

            {isSuperAdmin && (
              <RowActionButton
                label={t("row.manageImages", { count: imageCount })}
                onClick={() => onManageImages(car)}
              >
                <CameraIcon className="h-[18px] w-[18px] text-current" />
              </RowActionButton>
            )}

            {isSuperAdmin && (
              <RowActionButton
                label={t("row.editFeaturesCount", {
                  count: (car.features ?? []).length,
                })}
                onClick={() => onEditFeatures(car)}
              >
                <SlidersIcon className="h-[18px] w-[18px] text-current" />
              </RowActionButton>
            )}

            {isSuperAdmin && (
              <RowActionButton
                label={car.featured ? t("row.unfeature") : t("row.feature")}
                onClick={() => onToggleFeatured(car)}
                pressed={car.featured}
                tone={car.featured ? "featureOn" : undefined}
                busy={pending === "feature"}
              >
                <StarIcon className="h-[18px] w-[18px] text-current" />
              </RowActionButton>
            )}

            {isSuperAdmin && (
              <RowActionButton
                label={car.isHidden ? t("row.unhide") : t("row.hide")}
                onClick={() => onToggleHide(car)}
                disabled={blockedFromPublish}
                pressed={car.isHidden}
                tone={car.isHidden ? "hideOn" : undefined}
                busy={pending === "hide"}
              >
                {car.isHidden ? (
                  <EyeIcon className="h-[18px] w-[18px] text-current" />
                ) : (
                  <EyeOffIcon className="h-[18px] w-[18px] text-current" />
                )}
              </RowActionButton>
            )}

            <RowActionButton
              label={car.isSold ? t("row.markAvailable") : t("row.markSold")}
              onClick={() => onToggleSold(car)}
              pressed={car.isSold}
              tone={car.isSold ? "soldOn" : undefined}
              busy={pending === "sold"}
            >
              <CheckCircleIcon className="h-[18px] w-[18px] text-current" />
            </RowActionButton>

            {isSuperAdmin && (
              <RowActionButton
                label={t("row.delete")}
                onClick={() => onDelete(car)}
                tone="danger"
                busy={pending === "delete"}
              >
                <DeleteIcon className="h-[18px] w-[18px] text-current" />
              </RowActionButton>
            )}
          </div>
        </div>
      </article>

      {/* Full-screen image viewer — the photo covers the whole screen,
          with a close button in the top bar (Esc closes it too). */}
      {galleryOpen && galleryImages.length > 0 && (
        <div
          className="fixed inset-0 z-[100] flex flex-col bg-black"
          role="dialog"
          aria-modal="true"
          aria-label={carTitle(car)}
        >
          <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/10 px-3 sm:px-5">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-white sm:text-base">
                {carTitle(car)}
              </h2>
              <p className="mt-0.5 text-xs text-white/60">
                {activeImage + 1} / {imageCount}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setGalleryOpen(false)}
              aria-label={t("row.closeGallery")}
              title={t("row.closeGallery")}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass"
            >
              <CloseIcon className="h-5 w-5 text-white" />
            </button>
          </div>

          <div className="relative min-h-0 flex-1 bg-black">
            <img
              key={galleryImages[activeImage].url}
              src={galleryImages[activeImage].url}
              alt={`${carTitle(car)} — ${activeImage + 1}`}
              className="h-full w-full object-contain"
            />

            {imageCount > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => changeImage(-1)}
                  aria-label={t("row.previousImage")}
                  className="absolute start-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur transition-colors hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass sm:start-4 sm:h-12 sm:w-12"
                >
                  <ChevronLeftIcon className="h-6 w-6 text-white" />
                </button>

                <button
                  type="button"
                  onClick={() => changeImage(1)}
                  aria-label={t("row.nextImage")}
                  className="absolute end-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur transition-colors hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass sm:end-4 sm:h-12 sm:w-12"
                >
                  <ChevronRightIcon className="h-6 w-6 text-white" />
                </button>
              </>
            )}
          </div>

          {imageCount > 1 && (
            <div className="flex shrink-0 gap-2 overflow-x-auto border-t border-white/10 bg-black p-3">
              {galleryImages.map((image, index) => (
                <button
                  key={`${image.id}-${index}`}
                  type="button"
                  onClick={() => setActiveImage(index)}
                  aria-label={t("row.viewImage", { count: index + 1 })}
                  aria-current={
                    activeImage === index ? "true" : undefined
                  }
                  className={`h-16 w-24 shrink-0 overflow-hidden rounded-lg border-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass ${
                    activeImage === index
                      ? "border-brass opacity-100"
                      : "border-white/15 opacity-60 hover:border-white/50 hover:opacity-100"
                  }`}
                >
                  <img
                    src={image.url}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
};
