import AddIconModule from '@atlaskit/icon/core/add'
import ArrowLeftIconModule from '@atlaskit/icon/core/arrow-left'

// These Atlaskit entry points ship as CommonJS. Vite 8 exposes their module
// object to ESM callers, while the Node test runner unwraps the default export.
function iconComponent<T>(icon: T | { default: T }): T {
  return typeof icon === 'object' && icon !== null && 'default' in icon
    ? icon.default
    : icon
}

export const AddIcon = iconComponent(AddIconModule)
export const ArrowLeftIcon = iconComponent(ArrowLeftIconModule)
