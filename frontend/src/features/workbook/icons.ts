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

// These Atlaskit entry points ship as CommonJS. Vite 8 exposes their module
// object to ESM callers, while the Node test runner unwraps the default export.
function iconComponent<T>(icon: T | { default: T }): T {
  return typeof icon === 'object' && icon !== null && 'default' in icon
    ? icon.default
    : icon
}

export const AddIcon = iconComponent(AddIconModule)
export const ArrowLeftIcon = iconComponent(ArrowLeftIconModule)
export const DownloadIcon = iconComponent(DownloadIconModule)
export const RefreshIcon = iconComponent(RefreshIconModule)
export const ChevronLeftIcon = iconComponent(ChevronLeftIconModule)
export const ChevronRightIcon = iconComponent(ChevronRightIconModule)
export const CrossIcon = iconComponent(CrossIconModule)
export const UndoIconExp = iconComponent(UndoIcon)
export const RedoIconExp = iconComponent(RedoIcon)
export const CopyIconExp = iconComponent(CopyIcon)
export const PasteIcon = iconComponent(ClipboardIcon)
export const BoldIcon = iconComponent(TextBoldIcon)
export const ItalicsIcon = iconComponent(TextItalicIcon)
export const FilterIconExp = iconComponent(FilterIcon)
export const StrikethroughIcon = iconComponent(TextStrikethroughIcon)
export const FillColourIcon = iconComponent(PaintBucketIcon)
export const AlignLeftIcon = iconComponent(AlignTextLeftIcon)
export const AlignCenterIcon = iconComponent(AlignTextCenterIcon)
export const AlignRightIcon = iconComponent(AlignTextRightIcon)
export const BorderIcon = iconComponent(BorderIconModule)
export const MoreIcon = iconComponent(ShowMoreVerticalIcon)
// one per sheet type, for the type pill in the header
export const GridIcon = iconComponent(GridIconModule)
export const WorkItemIcon = iconComponent(WorkItemIconModule)
export const SprintIcon = iconComponent(SprintIconModule)
export const UploadIcon = iconComponent(UploadIconModule)