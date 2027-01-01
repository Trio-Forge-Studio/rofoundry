# Desktop design system

The desktop app has one stylesheet, [`styles.css`](../apps/desktop/src/renderer/styles.css), and one folder of shared components, [`ui/`](../apps/desktop/src/renderer/ui). A feature composes them with Tailwind classes in its own TSX. `vp run check` enforces the rules below with [`@shadcn/lint`](https://github.com/shadcn-ui/lint) and Oxlint.

## Rules

- **No new stylesheet.** Only `index.html` loads `styles.css`. It holds the theme, the base styles, the glass materials and the markup that we do not write in JSX, such as Markdown replies and the CodeMirror editor.
- **No raw controls.** Use the components of `ui/` in place of `<button>`, `<input>`, `<textarea>`, `<select>` and `<dialog>`.
- **A component owns its look.** Pass it layout classes only, such as a margin or a width. If a design needs another look, add a variant to the component.
- **Theme values only.** Use the colors, text sizes, spacing, radii and shadows of the theme. An arbitrary value such as `w-[304px]` is for layout only.
- **No inline style.** Pass a value that is computed at run time through a custom property: `className="w-(--progress)" style={{ "--progress": percent + "%" }}`.
- **No class without a style.** Use a `data-` attribute as a hook for a test, a script or an ancestor.

## Components

| Need                                                        | Use                                                                                                         |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| An action with a label                                      | `Button`, with a `variant` and a `size`                                                                     |
| An action with only an icon                                 | `IconButton`                                                                                                |
| An entry of a menu or a sidebar                             | `Row`                                                                                                       |
| A clickable card, tile or swatch                            | `Pressable`                                                                                                 |
| A link, or the trigger or close part of a Base UI component | `buttonVariants` or `iconButtonVariants`                                                                    |
| A text field                                                | `Input`, `Textarea` or `SearchField`                                                                        |
| An on or off setting                                        | `Switch`, or `Checkbox` in a form                                                                           |
| A value on a range                                          | `Slider`                                                                                                    |
| A few exclusive choices                                     | `Segment` with `SegmentItem`                                                                                |
| A longer list of choices                                    | `Select`                                                                                                    |
| A dialog                                                    | `Backdrop`, `DialogPopup` and `DialogClose`                                                                 |
| A page of settings                                          | `SettingsHeader`, `SettingsPage`, `SettingsTitle`, `SettingsGroup`, `SettingsRow` and `SettingsDescription` |
| A color                                                     | `ColorInput`                                                                                                |
| A menu or a popover                                         | `popupVariants` and `menuItemVariants`                                                                      |
| A number next to a title                                    | `Count`                                                                                                     |
| An icon beside one line of text                             | `IconLine` with `IconLineText`. Never move the icon by hand                                                 |
| A tooltip                                                   | A `title` attribute, or `Hint` for a richer one                                                             |

`cn` joins classes, and a later class wins over an earlier one.

## Scale

The root font size is the user's interface size, 15px by default, and spacing and text follow it. So `text-xs` is 12px, `text-sm` is 13px and `h-8` is 30px by default. Radii do not follow it: controls use `rounded-md` (8px), cards and groups `rounded-2xl` (14px) and dialogs `rounded-3xl` (18px).

The theme sets the colors at run time from the user's palette, so a color must come from a token. `ink`, `muted` and `line` go on `canvas`. `panel`, `raised`, `sidebar`, `chrome`, `selection` and `bubble` each have their own `-ink`. To shade any surface, use the current color: `bg-current/10`.
