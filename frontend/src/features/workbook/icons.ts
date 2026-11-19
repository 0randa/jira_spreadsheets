import AddIconModule from '@atlaskit/icon/core/add'
import ArrowLeftIconModule from '@atlaskit/icon/core/arrow-left'
import DownloadIconModule from '@atlaskit/icon/core/download'
import RefreshIconModule from '@atlaskit/icon/core/refresh'
import ChevronLeftIconModule from '@atlaskit/icon/core/chevron-left'
import ChevronRightIconModule from '@atlaskit/icon/core/chevron-right'
import CrossIconModule from '@atlaskit/icon/core/cross'
import UndoIcon from '@atlaskit/icon/core/undo';
import RedoIcon from '@atlaskit/icon/core/redo';
import CopyIcon from '@atlaskit/icon/core/copy';
import ClipboardIcon from '@atlaskit/icon/core/clipboard';
import TextBoldIcon from '@atlaskit/icon/core/text-bold';
import TextItalicIcon from '@atlaskit/icon/core/text-italic';
import FilterIcon from '@atlaskit/icon/core/filter';
import TextStrikethroughIcon from '@atlaskit/icon/core/text-strikethrough';
import PaintBucketIcon from '@atlaskit/icon/core/paint-bucket';
import AlignTextLeftIcon from '@atlaskit/icon/core/align-text-left';
import AlignTextCenterIcon from '@atlaskit/icon/core/align-text-center';
import AlignTextRightIcon from '@atlaskit/icon/core/align-text-right';
import BorderIconModule from '@atlaskit/icon/core/border';
import ShowMoreVerticalIcon from '@atlaskit/icon/core/show-more-vertical';
import GridIconModule from '@atlaskit/icon/core/grid'
import WorkItemIconModule from '@atlaskit/icon/core/work-item'
import SprintIconModule from '@atlaskit/icon/core/sprint'
import UploadIconModule from '@atlaskit/icon/core/upload'

/**
 * Gets the icon component out of an Atlaskit icon import.
 * these entry points ship as CommonJS. Vite 8 exposes their module object to
 * ESM callers, while the Node test runner unwraps the default export
 *
 * @param icon the imported icon, or a module object holding it as default
 * @returns the icon component itself
 */
function iconComponent<T>(icon: T | { default: T }): T {
  return typeof icon === 'object' && icon !== null && 'default' in icon
    ? icon.default
    : icon
}

/** Plus sign, for the add worksheet and add query buttons. */
export const AddIcon = iconComponent(AddIconModule)

/** Arrow pointing left, for the back button. */
export const ArrowLeftIcon = iconComponent(ArrowLeftIconModule)

/** Arrow pointing down into a tray, for exporting a sheet. */
export const DownloadIcon = iconComponent(DownloadIconModule)

/** Circular arrows, for the refresh button. */
export const RefreshIcon = iconComponent(RefreshIconModule)

/** Chevron pointing left, for scrolling the tabs left. */
export const ChevronLeftIcon = iconComponent(ChevronLeftIconModule)

/** Chevron pointing right, for scrolling the tabs right. */
export const ChevronRightIcon = iconComponent(ChevronRightIconModule)

/** Cross, for close buttons. */
export const CrossIcon = iconComponent(CrossIconModule)

/** Arrow curving back, for the undo button. */
export const UndoIconExp = iconComponent(UndoIcon)

/** Arrow curving forward, for the redo button. */
export const RedoIconExp = iconComponent(RedoIcon)

/** Two overlapping pages, for the copy button. */
export const CopyIconExp = iconComponent(CopyIcon)

/** Clipboard, for the paste button. */
export const PasteIcon = iconComponent(ClipboardIcon)

/** Bold B, for the bold button. */
export const BoldIcon = iconComponent(TextBoldIcon)

/** Italic I, for the italic button. */
export const ItalicsIcon = iconComponent(TextItalicIcon)

/** Funnel, for the filter and cell query buttons. */
export const FilterIconExp = iconComponent(FilterIcon)

/** Struck-through S, for the strikethrough button. */
export const StrikethroughIcon = iconComponent(TextStrikethroughIcon)

/** Paint bucket, for the fill colour button. */
export const FillColourIcon = iconComponent(PaintBucketIcon)

/** Left-aligned lines, for the align left button. */
export const AlignLeftIcon = iconComponent(AlignTextLeftIcon)

/** Centred lines, for the align centre button. */
export const AlignCenterIcon = iconComponent(AlignTextCenterIcon)

/** Right-aligned lines, for the align right button. */
export const AlignRightIcon = iconComponent(AlignTextRightIcon)

/** Square outline, for the borders menu. */
export const BorderIcon = iconComponent(BorderIconModule)

/** Three vertical dots, for the more actions menu. */
export const MoreIcon = iconComponent(ShowMoreVerticalIcon)

/** Grid, the Blank Grid and Import CSV type pill in the header. */
export const GridIcon = iconComponent(GridIconModule)

/** Work item, the From Jira type pill in the header. */
export const WorkItemIcon = iconComponent(WorkItemIconModule)

/** Sprint, the Sprint Capacity type pill in the header. */
export const SprintIcon = iconComponent(SprintIconModule)

/** Arrow pointing up out of a tray, for importing a CSV. */
export const UploadIcon = iconComponent(UploadIconModule)
