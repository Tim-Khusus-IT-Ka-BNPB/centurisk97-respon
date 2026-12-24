import { cn } from "./cn";

// The heading of a part of a public page, the size of a service's name on the home, and at large text never under the words
// it heads.
export const SECTION_TITLE =
  "text-[max(1rem,min(8.5vw,clamp(1.75rem,1.3rem+1.4vw,2.5rem)))] leading-[1.12] font-semibold tracking-[-0.034em] text-balance";

// A band of shallow water from one edge of the screen to the other, round words that keep the page's column. Its
// ground is a shadow cut to the band's height, so no scrollbar's width can make the page scroll sideways.
export const SHOAL_BAND = "bg-shoal py-12 shadow-[0_0_0_100vmax_var(--shoal)] [clip-path:inset(0_-100vmax)] lg:py-16";

// Around the kit's section list and its sections: beside the text the list stands on the page itself, with no panel
// round it, and the headings are the public pages' own.
export const READING = cn(
  "lg:[&_[data-section-nav]>ul]:rounded-none lg:[&_[data-section-nav]>ul]:border-0 lg:[&_[data-section-nav]>ul]:bg-transparent lg:[&_[data-section-nav]>ul]:px-0 lg:[&_[data-section-nav]>ul]:pt-0",
  // A list longer than the screen fades out at its foot, for no panel's edge ends it there.
  "lg:[&_[data-section-nav]>ul]:scroll-pb-8 lg:[&_[data-section-nav]>ul]:pb-8 lg:[&_[data-section-nav]>ul]:[mask-image:linear-gradient(to_bottom,#000_calc(100%-2rem),transparent)]",
  // The phone's row of chips starts at the page's edge: its scroll stops where its padding ends, and the unseen name
  // of the first group leaves no gap before the first chip.
  "max-lg:md:[&_[data-section-nav]>ul]:scroll-px-6 max-lg:[&_[data-section-nav]>ul>li:nth-child(2)[aria-hidden]]:-me-2",
  // The sections reach the page's own edge, where its other lines end.
  "[&_[data-section-nav]+div]:max-w-none",
  // The list scrolls on its own, so a focus ring outside a link would be cut at its sides.
  "lg:[&_[data-section-link]]:-outline-offset-2 lg:[&_[data-section-link]]:shadow-none! lg:[&_[data-section-link]:not([aria-current=true])]:bg-transparent lg:[&_[data-section-link]:hover]:bg-selected",
  "[&_section>div>h2]:text-[max(1rem,min(8.5vw,clamp(1.75rem,1.3rem+1.4vw,2.5rem)))] [&_section>div>h2]:leading-[1.12] [&_section>div>h2]:font-semibold [&_section>div>h2]:tracking-[-0.034em]",
);

// The column of a page that draws its own band (bleed), and in it the parts of a report on hairlines; the first of a
// column on a wide screen has no line of its own.
export const COLUMN = "mx-auto w-full max-w-[72rem] px-4 md:px-6";
export const REPORT_PART = "flex flex-col gap-4 border-t border-line pt-5 md:pt-6 lg:first:border-t-0 lg:first:pt-0";
