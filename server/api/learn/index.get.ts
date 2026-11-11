import { loadLearnLibrary } from '../../services/learn/library'
import { buildIndex } from '../../services/learn/build'

/** Learn hub index: sections + published article cards. Public (no sign-in). */
export default defineEventHandler(async () => buildIndex(await loadLearnLibrary()))
