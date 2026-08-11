// Slide Masters — defined once per deck (not per slide), so logo/footer/
// slide-number "chrome" is a real, reusable PowerPoint layout instead of
// being drawn by hand on every single slide (the previous addChrome()-per-
// slide approach). A side benefit: end users can tweak the deck's Slide
// Master afterward in PowerPoint itself and have it apply everywhere.
//
// Two masters: SC_TITLE (title slide — background + logo only, no footer/
// page number, matching a cover page) and SC_CONTENT (every other slide —
// background + logo + footer + slide number).

export const TITLE_MASTER = "SC_TITLE";
export const CONTENT_MASTER = "SC_CONTENT";

export function defineMasters(pres, theme, ctx) {
  const { sw, sh, config, logoDataUri } = ctx;
  const logoSize = 0.32;
  const logoObject = logoDataUri
    ? [{ image: { x: sw - logoSize - 0.35, y: sh - logoSize - 0.22, w: logoSize, h: logoSize, data: logoDataUri } }]
    : [];

  pres.defineSlideMaster({
    title: TITLE_MASTER,
    background: { color: theme.colors.titleSlideBackground },
    objects: logoObject,
  });

  const contentObjects = [...logoObject];
  if (config.footer) {
    contentObjects.push({
      text: {
        text: config.footer,
        options: {
          x: 0.5, y: sh - 0.36, w: sw - 2.2, h: 0.28,
          fontSize: 9, fontFace: theme.fonts.body, color: theme.colors.muted,
          align: "left", valign: "middle",
        },
      },
    });
  }

  pres.defineSlideMaster({
    title: CONTENT_MASTER,
    background: { color: theme.colors.background },
    objects: contentObjects,
    slideNumber:
      config.slideNumbers === false
        ? undefined
        : {
            x: sw - 0.9, y: sh - 0.38, w: 0.6, h: 0.3,
            fontFace: theme.fonts.body, fontSize: 10, color: theme.colors.muted, align: "right",
          },
  });
}
