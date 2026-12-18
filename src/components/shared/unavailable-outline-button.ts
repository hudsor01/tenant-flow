/**
 * The classes an outline Button takes while it is unavailable through
 * `aria-disabled` (66.2-39 fix round 4, G15): the reports' exports keep their
 * tab stop so the reason they are off stays reachable (OD-12), which leaves
 * pointer events on, so the outline variant's hover still painted on them: an
 * off Download PDF turned emerald under the pointer in light (`hover:bg-accent`
 * with `hover:text-accent-foreground`) and brightened to `input/50` in dark.
 *
 * Beside the not-allowed cursor and the half opacity, these restate the
 * resting fill and label under the pointer: `bg-background` in light,
 * `bg-input/30` in dark (later in the compiled CSS, so it wins there), and
 * the inherited label. Each beats the variant's hover by one attribute of
 * specificity. `button-caller-states.test.ts` measures the hover of every
 * `aria-disabled` `<Button>` site, and of every wrapper that takes
 * `className` by name, against its rest in both themes. It does not see
 * `IconButton` sites (IconButton passes `className` in its rest props): the
 * rent roll's month arrows, whose tests pin these classes instead.
 */
export const UNAVAILABLE_OUTLINE_BUTTON_CLASSES =
	"aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-background aria-disabled:hover:text-inherit dark:aria-disabled:hover:bg-input/30";

/**
 * The same for a default (primary) Button: the variant's hover darkens the
 * fill (`hover:bg-primary-text`, `dark:hover:bg-primary/90`), so the resting
 * `bg-primary` and its `text-primary-foreground` label are restated in both
 * themes.
 * The late notice dialog's primary is aria-disabled while an action runs, so
 * it keeps focus (66.5-24).
 */
export const UNAVAILABLE_DEFAULT_BUTTON_CLASSES =
	"aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-primary aria-disabled:hover:text-primary-foreground dark:aria-disabled:hover:bg-primary";
