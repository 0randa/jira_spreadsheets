// Handsontable: turns on its plugins (copy/paste, undo/redo, context menu...) for every grid
import { registerAllModules } from 'handsontable/registry'

// registering twice throws, and a module only runs once however many files
// import it, so each grid imports this file instead of calling it itself
registerAllModules()
