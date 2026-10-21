import AddIconModule from '@atlaskit/icon/core/add'
import ArrowLeftIconModule from '@atlaskit/icon/core/arrow-left'
import DownloadIconModule from '@atlaskit/icon/core/download'
import RefreshIconModule from '@atlaskit/icon/core/refresh'
import ChevronLeftIconModule from '@atlaskit/icon/core/chevron-left'
import ChevronRightIconModule from '@atlaskit/icon/core/chevron-right'
import CrossIconModule from '@atlaskit/icon/core/cross'
import StatusErrorIconModule from '@atlaskit/icon/core/status-error'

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
export const StatusErrorIcon = iconComponent(StatusErrorIconModule)
