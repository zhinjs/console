// Permissions of pages that load on demand. The route table needs them at start-up, and importing them from
// a page's model would put that model on the first screen.
export const REPLAY_PERMISSION = 'decisions:read'
export const AMBIENT_STATUS_PERMISSION = 'ambient:read'
export const SKILLS_STATUS_PERMISSION = 'skills:read'
